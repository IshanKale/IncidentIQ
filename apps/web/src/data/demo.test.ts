import { describe, expect, it } from "vitest";
import { analyzeRootCause } from "@incidentiq/telemetry/root-cause";
import { buildScenario, type DemoScenario } from "./demo";

describe("hosted demo scenarios", () => {
  it("ships telemetry only, with no precomputed answer", () => {
    const { events, incident, services } = buildScenario("database");
    expect(incident.hypotheses).toEqual([]);
    expect(incident.status).toBe("investigating");
    expect(incident.eventIds).toEqual(events.map((event) => event.id));
    expect(incident.evidence.every((evidence) => events.some((event) => event.id === evidence.eventId))).toBe(true);
    expect(services.find((service) => service.id === "database")?.health).toBe("down");
  });

  it("labels replay telemetry and uses synthetic secrets", () => {
    const { events, incident } = buildScenario("payment");
    expect(incident.source).toBe("hosted-replay");
    expect(events.every((event) => event.metadata.source === "synthetic-replay")).toBe(true);
    expect(events.some((event) => event.message.includes("demo-token-not-real"))).toBe(true);
  });

  it.each<[DemoScenario, string]>([
    ["database", "database"],
    ["payment", "payments"],
    ["network", "inventory"]
  ])("lets the deterministic analysis find the %s origin from telemetry alone", (scenario, origin) => {
    const { events } = buildScenario(scenario);
    expect(analyzeRootCause(events).suspects[0]).toMatchObject({ service: origin, role: "origin" });
  });
});
