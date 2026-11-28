import { describe, expect, it } from "vitest";
import type { Incident, TelemetryEvent } from "@incidentiq/contracts";
import { buildStageBatchPrompt, clusterTelemetry, estimatePromptTokens } from "./prompts";

const incident: Incident = {
  id: "incident-1",
  title: "Payment failure",
  severity: "critical",
  status: "investigating",
  createdAt: "2026-11-28T00:00:00.000Z",
  affectedServices: ["payments"],
  eventIds: ["evt-1", "evt-2"],
  evidence: [],
  hypotheses: [],
  source: "hosted-replay"
};

function event(id: string, message: string): TelemetryEvent {
  return { id, timestamp: "2026-11-28T00:00:00.000Z", service: "payments", severity: "error", message, eventType: "request", metadata: {} };
}

describe("prompt budgeting", () => {
  it("clusters variable duplicate logs while retaining evidence IDs", () => {
    const clusters = clusterTelemetry([event("evt-1", "timeout after 5000ms"), event("evt-2", "timeout after 6000ms")]);
    expect(clusters).toHaveLength(1);
    expect(clusters[0]).toMatchObject({ count: 2, eventIds: ["evt-1", "evt-2"] });
  });

  it("keeps local prompts within the conservative token estimate", () => {
    const events = Array.from({ length: 200 }, (_, index) => event(`evt-${index}`, `failure ${index} ${"x".repeat(2_000)}`));
    const prompt = buildStageBatchPrompt(["log-analysis"], incident, events, [], "private");
    expect(estimatePromptTokens(prompt)).toBeLessThanOrEqual(3_050);
    expect(prompt).toContain("omittedClusters");
  });
});
