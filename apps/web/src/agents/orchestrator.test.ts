import { describe, expect, it } from "vitest";
import type { Incident, TelemetryEvent } from "@incidentiq/contracts";
import type { HybridInferenceEngine } from "../inference/engine";
import type { InferenceRequest, InferenceResult } from "../inference/types";
import { InvestigationOrchestrator } from "./orchestrator";

const incident: Incident = {
  id: "incident-1",
  title: "Database outage",
  severity: "critical",
  status: "investigating",
  createdAt: "2026-11-28T00:00:00.000Z",
  affectedServices: ["database"],
  eventIds: ["evt-1"],
  evidence: [],
  hypotheses: [],
  source: "hosted-replay"
};
const events: TelemetryEvent[] = [{ id: "evt-1", timestamp: "2026-11-28T00:00:00.000Z", service: "database", severity: "critical", message: "connection refused", eventType: "dependency", metadata: {} }];

describe("InvestigationOrchestrator", () => {
  it("covers all five responsibilities with at most two model calls", async () => {
    const calls: InferenceRequest[] = [];
    const batches = [["log-analysis"], ["root-cause", "debugging", "recovery", "verification"]] as const;
    const fakeEngine = {
      async generate(request: InferenceRequest): Promise<InferenceResult> {
        calls.push(request);
        const stages = batches[calls.length - 1]!.map((stage) => ({ stage, summary: stage, evidenceIds: ["evt-1"], actions: [], hypotheses: [] }));
        return {
          text: JSON.stringify({ stages }),
          source: "IN_CLOUD",
          deterministicFallback: false,
          metric: { id: `metric-${calls.length}`, incidentId: request.incidentId, stage: request.stage, source: "IN_CLOUD", model: "test", durationMs: 1, success: true, timestamp: "2026-11-28T00:00:00.000Z", redactedFieldCount: 0 }
        };
      }
    } as unknown as HybridInferenceEngine;
    const progress: number[] = [];
    const result = await new InvestigationOrchestrator(fakeEngine).investigate(
      { incident, events, mode: "cloud", cloudConsent: true },
      (update) => progress.push(update.completedStages)
    );
    expect(calls).toHaveLength(2);
    expect(result.stages.map((stage) => stage.stage)).toEqual(["log-analysis", "root-cause", "debugging", "recovery", "verification"]);
    expect(progress).toEqual([0, 1, 5, 5]);
  });

  it("ranks the origin from telemetry when every model call fails", async () => {
    const at = (second: number, service: string, severity: TelemetryEvent["severity"], eventType: string, message: string): TelemetryEvent => ({
      id: `evt-${service}-${second}`,
      timestamp: new Date(Date.parse("2026-11-28T00:00:00.000Z") + second * 1_000).toISOString(),
      service,
      severity,
      message,
      eventType,
      metadata: {}
    });
    const dnsEvents = [
      at(0, "inventory", "error", "dependency.error", "getaddrinfo ENOTFOUND database.internal"),
      at(1, "payments", "info", "request.ok", "Payment ledger write committed in 9ms"),
      at(2, "orders", "warn", "request.degraded", "Inventory reservation unavailable; order held"),
      at(3, "gateway", "warn", "http.response", "Order accepted with delayed inventory confirmation")
    ];
    const failingEngine = {
      async generate(request: InferenceRequest, deterministicText: string): Promise<InferenceResult> {
        return {
          text: deterministicText,
          source: "DETERMINISTIC",
          deterministicFallback: true,
          metric: { id: `metric-${request.stage}`, incidentId: request.incidentId, stage: request.stage, source: "DETERMINISTIC", durationMs: 1, success: false, errorCode: "QUOTA_EXHAUSTED", timestamp: "2026-11-28T00:00:00.000Z", redactedFieldCount: 0 }
        };
      }
    } as unknown as HybridInferenceEngine;
    const result = await new InvestigationOrchestrator(failingEngine).investigate({
      incident: { ...incident, eventIds: dnsEvents.map((event) => event.id), affectedServices: ["inventory", "orders", "gateway"] },
      events: dnsEvents,
      mode: "cloud",
      cloudConsent: true
    });
    const rootCause = result.stages.find((stage) => stage.stage === "root-cause");
    expect(rootCause?.source).toBe("DETERMINISTIC");
    expect(rootCause?.hypotheses[0]).toMatchObject({ affectedService: "inventory", source: "deterministic" });
    expect(rootCause?.evidenceIds.every((id) => dnsEvents.some((event) => event.id === id))).toBe(true);
    expect(result.stages.find((stage) => stage.stage === "recovery")?.actions[0]).toContain("restore-dependency on inventory");
    expect(result.stages.flatMap((stage) => stage.hypotheses).map((hypothesis) => hypothesis.affectedService)).not.toContain(undefined);
  });
});
