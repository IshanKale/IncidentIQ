import { describe, expect, it } from "vitest";
import { GROUPING_GAP_MS, HEALTH_WINDOW_MS, TelemetryStore, type TelemetryInput } from "./store.js";

const start = Date.parse("2026-11-28T10:00:00.000Z");

function event(overrides: Partial<TelemetryInput> & { at?: number } = {}): TelemetryInput {
  const { at = start, ...rest } = overrides;
  return {
    timestamp: new Date(at).toISOString(),
    service: "payments",
    severity: "error",
    message: "Dependency timed out",
    eventType: "dependency_timeout",
    metadata: {},
    ...rest
  };
}

describe("TelemetryStore", () => {
  it("ignores duplicates and evicts the oldest events", () => {
    const store = new TelemetryStore({ maxEvents: 2 });
    const first = store.add(event({ id: "a", severity: "info" }), start);
    expect(store.add(event({ id: "a", severity: "info" }), start).duplicate).toBe(true);
    store.add(event({ id: "b", severity: "info" }), start);
    store.add(event({ id: "c", severity: "info" }), start);
    expect(store.snapshot(start).events.map((item) => item.id)).toEqual(["b", "c"]);
    expect(store.add(event({ id: "a", severity: "info" }), start).duplicate).toBe(false);
    expect(first.event.service).toBe("payments");
  });

  it("derives health from the worst severity in the window, not the last event", () => {
    const store = new TelemetryStore();
    store.add(event({ id: "1", severity: "critical" }), start);
    store.add(event({ id: "2", severity: "warn", eventType: "latency_threshold" }), start + 1_000);
    const health = (now: number) => store.snapshot(now).services.find((service) => service.id === "payments")?.health;
    expect(health(start + 1_000)).toBe("down");
    expect(health(start + HEALTH_WINDOW_MS + 1)).toBe("degraded");
    expect(health(start + HEALTH_WINDOW_MS + 1_001)).toBe("healthy");
  });

  it("adds referenced dependencies as unobserved nodes", () => {
    const store = new TelemetryStore();
    const result = store.add(event({ severity: "info", metadata: { dependencies: ["Database"] } }), start);
    expect(result.services.map((service) => [service.id, service.health])).toEqual([
      ["payments", "healthy"],
      ["database", "unknown"]
    ]);
  });

  it("groups by trace and by related services within a sliding gap", () => {
    const store = new TelemetryStore();
    const first = store.add(event({ id: "1", traceId: "t1" }), start).incident;
    const sameTrace = store.add(event({ id: "2", traceId: "t1", service: "search" }), start).incident;
    const related = store.add(event({ id: "3", service: "orders", at: start + GROUPING_GAP_MS - 1 }), start).incident;
    // The gap is measured from the last failure, so a long outage stays one incident.
    const later = store.add(event({ id: "4", service: "gateway", at: start + 2 * GROUPING_GAP_MS - 2 }), start).incident;
    const unrelated = store.add(event({ id: "5", service: "search", at: start + 10 * GROUPING_GAP_MS }), start).incident;

    expect(sameTrace?.id).toBe(first?.id);
    expect(related?.id).toBe(first?.id);
    expect(later?.id).toBe(first?.id);
    expect(unrelated?.id).not.toBe(first?.id);
    expect(store.getIncident(first?.id ?? "")?.affectedServices).toEqual(["payments", "search", "orders", "gateway"]);
  });

  it("titles an incident after its most severe failure", () => {
    const store = new TelemetryStore();
    const first = store.add(event({ id: "1", eventType: "request_failed" }), start).incident;
    expect(first?.title).toBe("Request failed");
    const escalated = store.add(event({ id: "2", severity: "critical", eventType: "database_unavailable" }), start).incident;
    expect(escalated?.title).toBe("Database unavailable");
    expect(escalated?.severity).toBe("critical");
  });

  it("resolves one incident and restarts health windows", () => {
    const store = new TelemetryStore();
    const incident = store.add(event({ id: "1", severity: "critical" }), start).incident;
    const resolved = store.resolveIncident(incident?.id ?? "", "payments", start + 5_000);
    expect(resolved?.incident.status).toBe("resolved");
    expect(resolved?.services.find((service) => service.id === "payments")?.health).toBe("healthy");
    const next = store.add(event({ id: "2" }), start + 6_000).incident;
    expect(next?.id).not.toBe(incident?.id);
  });

  it("returns copies so callers cannot mutate stored incidents", () => {
    const store = new TelemetryStore();
    const incident = store.add(event({ id: "1" }), start).incident;
    incident?.eventIds.push("forged");
    expect(store.getIncident(incident?.id ?? "")?.eventIds).toEqual(["1"]);
  });
});
