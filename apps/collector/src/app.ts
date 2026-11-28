import { timingSafeEqual } from "node:crypto";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyReply } from "fastify";
import { z } from "zod";
import { TelemetryStore } from "./store.js";

const ingestSchema = z.object({
  id: z.string().min(1).max(128).optional(),
  timestamp: z.string().datetime(),
  service: z.string().min(1).max(80),
  severity: z.enum(["debug", "info", "warn", "error", "critical"]),
  message: z.string().min(1).max(16_384),
  traceId: z.string().max(128).optional(),
  spanId: z.string().max(128).optional(),
  eventType: z.string().min(1).max(80),
  metadata: z.record(z.string(), z.unknown()).default({})
});
const fileSchema = z.object({ content: z.string().max(1_000_000) });
const recoverySchema = z.object({
  incidentId: z.string().min(1),
  type: z.enum(["restore-dependency", "reset-latency", "clear-config-failure", "restore-service"]),
  target: z.enum(["database", "payments", "inventory", "orders"]),
  approved: z.literal(true)
});
const recoveryCompatibility: Record<z.infer<typeof recoverySchema>["type"], string[]> = {
  "restore-dependency": ["database", "payments", "inventory"],
  "reset-latency": ["payments"],
  "clear-config-failure": ["payments", "orders"],
  "restore-service": ["database", "payments", "inventory", "orders"]
};

export interface CollectorOptions {
  token?: string;
  allowedOrigins?: string[];
  scenarioControllerUrl?: string;
  scenarioToken?: string;
  maxEvents?: number;
}

export async function buildApp(options: CollectorOptions = {}) {
  const token = options.token ?? process.env.COLLECTOR_TOKEN ?? "incidentiq-local-dev";
  const allowedOrigins = options.allowedOrigins ?? (process.env.ALLOWED_ORIGINS ?? "http://localhost:5173").split(",");
  const store = new TelemetryStore(options.maxEvents ?? 2_000);
  const clients = new Set<FastifyReply>();
  const app = Fastify({ logger: false, bodyLimit: 1_100_000, requestTimeout: 10_000 });

  await app.register(cors, {
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) callback(null, true);
      else callback(new Error("Origin not allowed"), false);
    },
    methods: ["GET", "POST"]
  });
  await app.register(rateLimit, { max: 240, timeWindow: "1 minute" });

  app.addHook("onRequest", async (request, reply) => {
    if (request.url === "/health") return;
    const supplied = request.headers["x-incidentiq-token"];
    if (typeof supplied !== "string" || !safeEqual(supplied, token)) return reply.code(401).send({ error: "Unauthorized" });
  });

  app.get("/health", async () => ({ status: "ok", eventCount: store.events.length, sseClients: clients.size }));
  app.get("/v1/snapshot", async () => store.snapshot());
  app.get("/v1/events", async (request) => {
    const query = z.object({ limit: z.coerce.number().int().min(1).max(500).default(100) }).parse(request.query);
    return { events: store.events.slice(-query.limit) };
  });

  app.post("/v1/telemetry", async (request, reply) => {
    const parsed = ingestSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid telemetry", issues: parsed.error.issues });
    const result = store.add(parsed.data);
    broadcast(clients, "telemetry", result.event);
    if (result.incident) broadcast(clients, "incident", result.incident);
    return reply.code(202).send({ id: result.event.id, incidentId: result.incident?.id });
  });

  app.post("/v1/ingest/file", async (request, reply) => {
    const parsed = fileSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid file input" });
    const lines = parsed.data.content.split(/\r?\n/u).filter(Boolean);
    if (lines.length > 5_000) return reply.code(413).send({ error: "Too many records" });
    let accepted = 0;
    const errors: number[] = [];
    for (const [index, line] of lines.entries()) {
      try {
        const event = ingestSchema.parse(JSON.parse(line) as unknown);
        const result = store.add(event);
        broadcast(clients, "telemetry", result.event);
        accepted += 1;
      } catch {
        errors.push(index + 1);
      }
    }
    return reply.code(errors.length ? 207 : 202).send({ accepted, rejectedLines: errors });
  });

  app.get("/v1/stream", async (request, reply) => {
    reply.hijack();
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no"
    });
    reply.raw.write("event: ready\ndata: {}\n\n");
    clients.add(reply);
    const heartbeat = setInterval(() => reply.raw.write(": heartbeat\n\n"), 15_000);
    request.raw.on("close", () => {
      clearInterval(heartbeat);
      clients.delete(reply);
    });
  });

  app.post("/v1/recovery", async (request, reply) => {
    const parsed = recoverySchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid or unapproved recovery action" });
    if (!recoveryCompatibility[parsed.data.type].includes(parsed.data.target)) return reply.code(403).send({ error: "Action is not allowlisted for target" });
    const incident = store.incidents.find((item) => item.id === parsed.data.incidentId);
    if (!incident) return reply.code(404).send({ error: "Incident not found" });
    const controller = options.scenarioControllerUrl ?? process.env.SCENARIO_CONTROLLER_URL;
    if (controller) {
      const response = await fetch(`${controller}/recover`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-scenario-token": options.scenarioToken ?? process.env.SCENARIO_TOKEN ?? "" },
        body: JSON.stringify({ action: parsed.data.type, target: parsed.data.target }),
        signal: AbortSignal.timeout(5_000)
      });
      if (!response.ok) return reply.code(502).send({ error: "Sandbox controller rejected recovery" });
    }
    store.markRecovered(parsed.data.target);
    const result = { ...parsed.data, result: "succeeded", executedAt: new Date().toISOString() };
    broadcast(clients, "recovery", result);
    return result;
  });

  app.setErrorHandler((error, _request, reply) => {
    const message = error instanceof Error ? error.message : "Unknown error";
    const status = message === "Origin not allowed" ? 403 : 500;
    reply.code(status).send({ error: status === 500 ? "Internal collector error" : message });
  });

  return { app, store };
}

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function broadcast(clients: Set<FastifyReply>, event: string, data: unknown): void {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of clients) client.raw.write(payload);
}
