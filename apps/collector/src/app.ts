import { timingSafeEqual } from "node:crypto";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import Fastify, { LogController, type FastifyError, type FastifyServerOptions } from "fastify";
import { z } from "zod";
import { recoveryActionSchema, telemetryEventSchema } from "@incidentiq/contracts";
import { isRecoveryAllowed } from "@incidentiq/telemetry";
import { DEV_TOKEN } from "./config.js";
import { EventHub } from "./stream.js";
import { TelemetryStore, type AddResult } from "./store.js";

export const SCENARIOS = ["database-outage", "payment-latency", "payment-config", "dependency-failure"] as const;

const MAX_FILE_LINES = 5_000;
const MAX_REPORTED_REJECTIONS = 100;
const CONTROLLER_TIMEOUT_MS = 5_000;

const ingestSchema = telemetryEventSchema.extend({ id: telemetryEventSchema.shape.id.optional() });
const fileSchema = z.object({ content: z.string().max(1_000_000) });
const eventsQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(500).default(100) });
const scenarioSchema = z.object({ scenario: z.enum(SCENARIOS) });
const scenarioStateSchema = z.object({ active: z.string() });
const recoverySchema = z.object({
  incidentId: z.string().min(1).max(128),
  type: recoveryActionSchema.shape.type,
  target: z.string().min(1).max(80),
  approved: z.literal(true)
});

export interface CollectorOptions {
  token?: string;
  allowedOrigins?: string[];
  scenarioControllerUrl?: string | undefined;
  scenarioToken?: string;
  recoveryVerificationUrl?: string;
  recoveryVerificationChecks?: number;
  recoveryVerifier?: (() => Promise<boolean>) | undefined;
  maxEvents?: number;
  rateLimitPerMinute?: number;
  logger?: FastifyServerOptions["logger"];
  now?: () => number;
}

export async function buildApp(options: CollectorOptions = {}) {
  const token = options.token ?? DEV_TOKEN;
  const allowedOrigins = new Set(options.allowedOrigins ?? ["http://localhost:5173", "http://127.0.0.1:5173"]);
  const controllerUrl = options.scenarioControllerUrl;
  const now = options.now ?? Date.now;
  const store = new TelemetryStore({ maxEvents: options.maxEvents ?? 2_000 });
  const hub = new EventHub();
  const app = Fastify({
    logger: options.logger ?? false,
    // Every telemetry POST would otherwise log two lines; errors are still logged below.
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: 1_100_000,
    requestTimeout: 10_000
  });

  await app.register(cors, {
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin)) callback(null, true);
      else callback(Object.assign(new Error("Origin not allowed"), { statusCode: 403 }), false);
    },
    methods: ["GET", "POST"],
    allowedHeaders: ["content-type", "x-incidentiq-token", "last-event-id"],
    maxAge: 600
  });
  await app.register(rateLimit, {
    max: options.rateLimitPerMinute ?? 1_200,
    timeWindow: "1 minute",
    allowList: (request) => request.url === "/health"
  });

  app.addHook("onRequest", async (request, reply) => {
    if (request.url === "/health" || request.method === "OPTIONS") return;
    const supplied = request.headers["x-incidentiq-token"];
    if (typeof supplied !== "string" || !safeEqual(supplied, token)) {
      return reply.code(401).send({ error: "Unauthorized" });
    }
  });
  app.addHook("preClose", async () => hub.close());

  const publish = (result: AddResult) => {
    if (result.duplicate) return;
    hub.publish("telemetry", result.event);
    for (const service of result.services) hub.publish("service", service);
    if (result.incident) hub.publish("incident", result.incident);
  };

  const callController = async (path: string, init: RequestInit = {}) => {
    if (!controllerUrl) return { error: 503, message: "Scenario controller is not configured" } as const;
    try {
      const response = await fetch(`${controllerUrl}${path}`, {
        ...init,
        headers: { "content-type": "application/json", "x-scenario-token": options.scenarioToken ?? "" },
        signal: AbortSignal.timeout(CONTROLLER_TIMEOUT_MS)
      });
      return { response } as const;
    } catch {
      return { error: 502, message: "Scenario controller is unreachable" } as const;
    }
  };

  app.get("/health", async () => ({
    status: "ok",
    eventCount: store.eventCount,
    sseClients: hub.clientCount
  }));

  app.get("/v1/snapshot", async () => store.snapshot(now()));

  app.get("/v1/events", async (request, reply) => {
    const query = eventsQuerySchema.safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: "limit must be an integer from 1 to 500" });
    return { events: store.snapshot(now()).events.slice(-query.data.limit) };
  });

  app.post("/v1/telemetry", async (request, reply) => {
    const parsed = ingestSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid telemetry", issues: parsed.error.issues });
    const result = store.add(parsed.data, now());
    publish(result);
    return reply.code(202).send({ id: result.event.id, duplicate: result.duplicate, incidentId: result.incident?.id });
  });

  app.post("/v1/ingest/file", async (request, reply) => {
    const parsed = fileSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Expected {\"content\": \"<NDJSON>\"}" });
    const lines = parsed.data.content.split(/\r?\n/u).filter((line) => line.trim());
    if (lines.length > MAX_FILE_LINES) return reply.code(413).send({ error: `At most ${MAX_FILE_LINES} records per upload` });

    let accepted = 0;
    const rejected: number[] = [];
    const incidentIds = new Set<string>();
    for (const [index, line] of lines.entries()) {
      const event = ingestSchema.safeParse(parseJson(line));
      if (!event.success) {
        rejected.push(index + 1);
        continue;
      }
      const result = store.add(event.data, now());
      publish(result);
      if (result.incident) incidentIds.add(result.incident.id);
      accepted += 1;
    }
    return reply.code(rejected.length ? 207 : 202).send({
      accepted,
      rejectedCount: rejected.length,
      rejectedLines: rejected.slice(0, MAX_REPORTED_REJECTIONS),
      incidentIds: [...incidentIds]
    });
  });

  app.get("/v1/stream", (request, reply) => {
    hub.attach(request, reply);
  });

  app.get("/v1/scenarios", async (_request, reply) => {
    const outcome = await callController("/state");
    if ("error" in outcome) return reply.code(outcome.error).send({ error: outcome.message });
    const state = scenarioStateSchema.safeParse(await outcome.response.json().catch(() => null));
    if (!outcome.response.ok || !state.success) return reply.code(502).send({ error: "Scenario controller returned an invalid state" });
    return { active: state.data.active, available: SCENARIOS };
  });

  app.post("/v1/scenarios", async (request, reply) => {
    const parsed = scenarioSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: `scenario must be one of ${SCENARIOS.join(", ")}` });
    const outcome = await callController("/inject", { method: "POST", body: JSON.stringify(parsed.data) });
    if ("error" in outcome) return reply.code(outcome.error).send({ error: outcome.message });
    if (!outcome.response.ok) return reply.code(502).send({ error: "Scenario controller rejected the injection" });
    hub.publish("scenario", { active: parsed.data.scenario });
    return reply.code(202).send({ active: parsed.data.scenario });
  });

  app.post("/v1/recovery", async (request, reply) => {
    const parsed = recoverySchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Recovery must be approved and name a known action" });
    const action = parsed.data;
    if (!isRecoveryAllowed(action)) return reply.code(403).send({ error: "Action is not allowlisted for target" });

    const incident = store.getIncident(action.incidentId);
    if (!incident) return reply.code(404).send({ error: "Incident not found" });
    if (incident.status === "resolved") return reply.code(409).send({ error: "Incident is already resolved" });

    if (controllerUrl) {
      const outcome = await callController("/recover", {
        method: "POST",
        body: JSON.stringify({ action: action.type, target: action.target })
      });
      if ("error" in outcome) return reply.code(outcome.error).send({ error: outcome.message });
      if (outcome.response.status === 403) {
        return reply.code(409).send({ error: "Action does not match the active sandbox failure" });
      }
      if (!outcome.response.ok) return reply.code(502).send({ error: "Scenario controller rejected recovery" });
    }

    const recovering = store.markRecovering(action.incidentId);
    if (recovering) hub.publish("incident", recovering);
    const executedAt = new Date(now()).toISOString();
    const verificationUrl = options.recoveryVerificationUrl ?? process.env.RECOVERY_VERIFICATION_URL;
    const requiredChecks = Math.min(5, Math.max(1, options.recoveryVerificationChecks ?? 3));
    const verification = options.recoveryVerifier
      ? await verifyRecovery(options.recoveryVerifier, requiredChecks)
      : verificationUrl
        ? await verifyRecovery(() => probeRecoveryPath(verificationUrl), requiredChecks)
        : { status: "passed" as const, passedChecks: 1, requiredChecks: 1 };
    const resolved = verification.status === "passed" ? store.resolveIncident(action.incidentId, action.target, now()) : undefined;
    const result = {
      ...action,
      result: verification.status === "passed" ? "succeeded" as const : "failed" as const,
      executedAt,
      verification: { ...verification, completedAt: new Date(now()).toISOString() }
    };
    hub.publish("recovery", result);
    if (resolved) {
      hub.publish("incident", resolved.incident);
      for (const service of resolved.services) hub.publish("service", service);
    }
    return result;
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const status = error.statusCode && error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 500;
    if (status === 500) request.log.error(error);
    return reply.code(status).send({ error: status === 500 ? "Internal collector error" : error.message });
  });

  return { app, store, hub };
}

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function parseJson(line: string): unknown {
  try {
    return JSON.parse(line) as unknown;
  } catch {
    return undefined;
  }
}

async function probeRecoveryPath(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(4_000) });
    return response.ok;
  } catch {
    return false;
  }
}

async function verifyRecovery(check: () => Promise<boolean>, requiredChecks: number): Promise<{ status: "passed" | "failed"; passedChecks: number; requiredChecks: number }> {
  let passedChecks = 0;
  for (let index = 0; index < requiredChecks; index += 1) {
    if (!await check()) return { status: "failed", passedChecks, requiredChecks };
    passedChecks += 1;
    if (index + 1 < requiredChecks) await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return { status: "passed", passedChecks, requiredChecks };
}
