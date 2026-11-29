import { analyzeRootCause } from "@incidentiq/telemetry/root-cause";
import { describe, expect, it } from "vitest";
import { buildScenario } from "./demo";

describe("hosted demo scenarios", () => {
  it("groups a database outage with stable evidence references", () => {
    const { events, incident, services } = buildScenario("database");
    expect(events).toHaveLength(4);
    expect(incident.eventIds).toEqual(events.map((event) => event.id));
    expect(incident.hypotheses[0]?.affectedService).toBe("database");
    expect(incident.evidence.every((evidence) => events.some((event) => event.id === evidence.eventId))).toBe(true);
    expect(services.find((service) => service.id === "database")?.health).toBe("down");
  });

  it("labels replay telemetry and uses synthetic secrets", () => {
    const { events, incident } = buildScenario("payment");
    expect(incident.source).toBe("hosted-replay");
    expect(events.every((event) => event.metadata.source === "synthetic-replay")).toBe(true);
    expect(events.some((event) => event.message.includes("demo-token-not-real"))).toBe(true);
  });

  it("lets the deterministic ranker reach each scenario's origin from telemetry alone", () => {
    for (const scenario of ["database", "payment", "network"] as const) {
      const { events, incident } = buildScenario(scenario);
      expect(analyzeRootCause(events).suspects[0]?.service).toBe(incident.hypotheses[0]?.affectedService);
    }
  });

  it("keeps healthy services out of the affected list", () => {
    const { incident, services } = buildScenario("network");
    expect(incident.affectedServices).not.toContain("payments");
    expect(services.find((service) => service.id === "payments")?.health).toBe("healthy");
  });
});
