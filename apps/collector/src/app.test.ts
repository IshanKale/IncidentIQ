import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp, type CollectorOptions } from "./app.js";

const TOKEN = "test-token-123";
const headers = { "x-incidentiq-token": TOKEN };
const cleanup: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((close) => close()));
});

async function collector(options: CollectorOptions = {}) {
  const built = await buildApp({ token: TOKEN, ...options });
  cleanup.push(() => built.app.close());
  return built;
}

function event(overrides: Record<string, unknown> = {}) {
  return {
    timestamp: "2026-11-28T10:00:00.000Z",
    service: "payments",
    severity: "error",
    message: "Dependency timed out",
    traceId: "trace-1",
    eventType: "dependency_timeout",
    metadata: { dependencies: ["database"] },
    ...overrides
  };
}

/** Minimal stand-in for demo/scenarios that records the calls it receives. */
async function fakeController(recoverStatus = 200) {
  const calls: string[] = [];
  const server: Server = createServer((request, response) => {
    calls.push(`${request.method} ${request.url} ${request.headers["x-scenario-token"]}`);
    const status = request.url === "/recover" ? recoverStatus : 200;
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify({ active: "database-outage" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanup.push(() => new Promise((resolve) => server.close(resolve)));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, calls };
}

describe("collector authentication and errors", () => {
  it("rejects unauthenticated requests but leaves health open", async () => {
    const { app } = await collector();
    expect((await app.inject({ method: "POST", url: "/v1/telemetry", payload: event() })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
  });

  it("maps client errors to 4xx instead of 500", async () => {
    const { app } = await collector({ rateLimitPerMinute: 10 });
    const json = { ...headers, "content-type": "application/json" };
    const badJson = await app.inject({ method: "POST", url: "/v1/telemetry", headers: json, payload: "{bad" });
    const tooLarge = await app.inject({ method: "POST", url: "/v1/telemetry", headers: json, payload: JSON.stringify({ content: "a".repeat(1_200_000) }) });
    const badOrigin = await app.inject({ method: "GET", url: "/v1/snapshot", headers: { ...headers, origin: "https://evil.test" } });
    const badLimit = await app.inject({ method: "GET", url: "/v1/events?limit=0", headers });
    expect([badJson.statusCode, tooLarge.statusCode, badOrigin.statusCode, badLimit.statusCode]).toEqual([400, 413, 403, 400]);

    const codes = [];
    for (let index = 0; index < 12; index += 1) codes.push((await app.inject({ method: "GET", url: "/v1/events", headers })).statusCode);
    expect(codes.at(-1)).toBe(429);
  });

  it("answers CORS preflight for the token header", async () => {
    const { app } = await collector();
    const response = await app.inject({
      method: "OPTIONS",
      url: "/v1/stream",
      headers: { origin: "http://localhost:5173", "access-control-request-method": "GET", "access-control-request-headers": "x-incidentiq-token,last-event-id" }
    });
    expect(response.statusCode).toBe(204);
    expect(response.headers["access-control-allow-headers"]).toContain("last-event-id");
  });
});

describe("collector ingestion", () => {
  it("normalizes stable IDs and groups correlated failures", async () => {
    const { app, store } = await collector();
    const first = await app.inject({ method: "POST", url: "/v1/telemetry", headers, payload: event() });
    const duplicate = await app.inject({ method: "POST", url: "/v1/telemetry", headers, payload: event() });
    const related = await app.inject({ method: "POST", url: "/v1/telemetry", headers, payload: event({ service: "orders", message: "Payment failed" }) });
    expect(first.statusCode).toBe(202);
    expect(duplicate.json()).toMatchObject({ id: first.json().id, duplicate: true });
    expect(related.json().incidentId).toBe(first.json().incidentId);
    const snapshot = store.snapshot();
    expect(snapshot.events).toHaveLength(2);
    expect(snapshot.incidents[0]?.affectedServices).toEqual(["payments", "orders"]);
    expect(snapshot.services.find((service) => service.id === "database")?.health).toBe("unknown");
  });

  it("creates incidents from NDJSON uploads and reports rejected lines", async () => {
    const { app } = await collector();
    const content = [JSON.stringify(event()), "not json", JSON.stringify({ service: "x" }), JSON.stringify(event({ service: "orders", message: "upstream" }))].join("\n");
    const response = await app.inject({ method: "POST", url: "/v1/ingest/file", headers, payload: { content } });
    expect(response.statusCode).toBe(207);
    expect(response.json()).toMatchObject({ accepted: 2, rejectedCount: 2, rejectedLines: [2, 3] });
    expect(response.json().incidentIds).toHaveLength(1);
  });
});

describe("collector stream", () => {
  it("streams events with CORS headers and replays missed messages", async () => {
    const { app } = await collector();
    const base = await app.listen({ port: 0, host: "127.0.0.1" });
    const open = (extra: Record<string, string> = {}) => {
      const abort = new AbortController();
      cleanup.push(async () => abort.abort());
      return fetch(`${base}/v1/stream`, { headers: { ...headers, origin: "http://localhost:5173", ...extra }, signal: abort.signal });
    };

    const live = await open();
    expect(live.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
    expect(live.headers.get("content-type")).toContain("text/event-stream");
    await fetch(`${base}/v1/telemetry`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(event()) });
    const received = await readUntil(live, "event: incident");
    expect(received).toMatch(/id: 1\nevent: telemetry/u);
    expect(received).toContain("event: service");

    const resumed = await readUntil(await open({ "last-event-id": "1" }), "event: ready");
    expect(resumed).not.toContain("id: 1\n");
    expect(resumed).toContain("id: 2\n");
  });
});

describe("collector scenarios and recovery", () => {
  it("enforces approval, allowlist, existence, and single resolution", async () => {
    const { app } = await collector();
    const created = await app.inject({ method: "POST", url: "/v1/telemetry", headers, payload: event() });
    const incidentId = created.json().incidentId as string;
    const recover = (payload: Record<string, unknown>) => app.inject({ method: "POST", url: "/v1/recovery", headers, payload });

    expect((await recover({ incidentId, type: "reset-latency", target: "payments", approved: false })).statusCode).toBe(400);
    expect((await recover({ incidentId, type: "reset-latency", target: "database", approved: true })).statusCode).toBe(403);
    expect((await recover({ incidentId: "inc-missing", type: "reset-latency", target: "payments", approved: true })).statusCode).toBe(404);
    const approved = await recover({ incidentId, type: "reset-latency", target: "payments", approved: true });
    expect(approved.statusCode).toBe(200);
    expect(approved.json().result).toBe("succeeded");
    expect((await recover({ incidentId, type: "reset-latency", target: "payments", approved: true })).statusCode).toBe(409);
  });

  it("requires all sustained health probes before resolving", async () => {
    const recoveryVerifier = vi.fn(async () => true);
    const { app, store } = await collector({ recoveryVerifier, recoveryVerificationChecks: 3 });
    const created = await app.inject({ method: "POST", url: "/v1/telemetry", headers, payload: event() });
    const response = await app.inject({
      method: "POST",
      url: "/v1/recovery",
      headers,
      payload: { incidentId: created.json().incidentId, type: "reset-latency", target: "payments", approved: true }
    });
    expect(response.json().verification).toMatchObject({ status: "passed", passedChecks: 3, requiredChecks: 3 });
    expect(recoveryVerifier).toHaveBeenCalledTimes(3);
    expect(store.snapshot().incidents[0]?.status).toBe("resolved");
  });

  it("keeps an incident recovering when a sustained probe fails", async () => {
    const { app, store } = await collector({ recoveryVerifier: async () => false, recoveryVerificationChecks: 3 });
    const created = await app.inject({ method: "POST", url: "/v1/telemetry", headers, payload: event() });
    const response = await app.inject({
      method: "POST",
      url: "/v1/recovery",
      headers,
      payload: { incidentId: created.json().incidentId, type: "reset-latency", target: "payments", approved: true }
    });
    expect(response.json()).toMatchObject({ result: "failed", verification: { status: "failed", passedChecks: 0, requiredChecks: 3 } });
    expect(store.snapshot().incidents[0]?.status).toBe("recovering");
  });

  it("proxies scenario control with the scenario token", async () => {
    const controller = await fakeController();
    const { app } = await collector({ scenarioControllerUrl: controller.url, scenarioToken: "scenario-secret" });
    const injected = await app.inject({ method: "POST", url: "/v1/scenarios", headers, payload: { scenario: "database-outage" } });
    const state = await app.inject({ method: "GET", url: "/v1/scenarios", headers });
    const unknown = await app.inject({ method: "POST", url: "/v1/scenarios", headers, payload: { scenario: "rm -rf" } });
    expect(injected.statusCode).toBe(202);
    expect(state.json()).toMatchObject({ active: "database-outage" });
    expect(unknown.statusCode).toBe(400);
    expect(controller.calls).toEqual(["POST /inject scenario-secret", "GET /state scenario-secret"]);
  });

  it("reports a recovery that does not match the active failure as a conflict", async () => {
    const controller = await fakeController(403);
    const { app } = await collector({ scenarioControllerUrl: controller.url });
    const created = await app.inject({ method: "POST", url: "/v1/telemetry", headers, payload: event() });
    const response = await app.inject({
      method: "POST",
      url: "/v1/recovery",
      headers,
      payload: { incidentId: created.json().incidentId, type: "restore-service", target: "payments", approved: true }
    });
    expect(response.statusCode).toBe(409);
  });

  it("returns 503 when no scenario controller is configured", async () => {
    const { app } = await collector();
    expect((await app.inject({ method: "GET", url: "/v1/scenarios", headers })).statusCode).toBe(503);
  });
});

async function readUntil(response: Response, marker: string, timeoutMs = 3_000): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Response has no body");
  const decoder = new TextDecoder();
  let text = "";
  const deadline = Date.now() + timeoutMs;
  while (!text.includes(marker)) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${marker}; received ${text}`);
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  await reader.cancel();
  return text;
}
