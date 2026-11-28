import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";

const apps: Array<Awaited<ReturnType<typeof buildApp>>["app"]> = [];
afterEach(async () => Promise.all(apps.splice(0).map((app) => app.close())));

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

describe("collector", () => {
  it("rejects unauthenticated ingestion", async () => {
    const { app } = await buildApp({ token: "secret" });
    apps.push(app);
    const response = await app.inject({ method: "POST", url: "/v1/telemetry", payload: event() });
    expect(response.statusCode).toBe(401);
  });

  it("normalizes stable IDs and groups correlated failures", async () => {
    const { app, store } = await buildApp({ token: "secret" });
    apps.push(app);
    const headers = { "x-incidentiq-token": "secret" };
    const first = await app.inject({ method: "POST", url: "/v1/telemetry", headers, payload: event() });
    const duplicate = await app.inject({ method: "POST", url: "/v1/telemetry", headers, payload: event() });
    const related = await app.inject({ method: "POST", url: "/v1/telemetry", headers, payload: event({ service: "orders", message: "Payment failed" }) });
    expect(first.statusCode).toBe(202);
    expect(duplicate.json().id).toBe(first.json().id);
    expect(related.json().incidentId).toBe(first.json().incidentId);
    expect(store.events).toHaveLength(2);
    expect(store.incidents[0]?.affectedServices).toEqual(expect.arrayContaining(["payments", "orders"]));
  });

  it("enforces recovery approval and allowlist", async () => {
    const { app } = await buildApp({ token: "secret" });
    apps.push(app);
    const headers = { "x-incidentiq-token": "secret" };
    const created = await app.inject({ method: "POST", url: "/v1/telemetry", headers, payload: event() });
    const incidentId = created.json().incidentId as string;
    const unapproved = await app.inject({ method: "POST", url: "/v1/recovery", headers, payload: { incidentId, type: "reset-latency", target: "payments", approved: false } });
    const incompatible = await app.inject({ method: "POST", url: "/v1/recovery", headers, payload: { incidentId, type: "reset-latency", target: "database", approved: true } });
    const approved = await app.inject({ method: "POST", url: "/v1/recovery", headers, payload: { incidentId, type: "reset-latency", target: "payments", approved: true } });
    expect(unapproved.statusCode).toBe(400);
    expect(incompatible.statusCode).toBe(403);
    expect(approved.statusCode).toBe(200);
    expect(approved.json().result).toBe("succeeded");
  });
});
