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
});
