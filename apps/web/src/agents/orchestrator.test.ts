import type { InferenceMetric } from "@incidentiq/contracts";
import { describe, expect, it } from "vitest";
import { buildScenario } from "../data/demo";
import type { InferenceRequest, InferenceResult } from "../inference/types";
import { InvestigationOrchestrator } from "./orchestrator";

function metric(request: InferenceRequest, overrides: Partial<InferenceMetric> = {}): InferenceMetric {
  return {
    id: crypto.randomUUID(),
    incidentId: request.incidentId,
    stage: request.stage,
    source: "IN_CLOUD",
    durationMs: 10,
    success: true,
    timestamp: new Date().toISOString(),
    redactedFieldCount: 0,
    ...overrides
  };
}

/** Stands in for HybridInferenceEngine and records the stages it was asked to run. */
function fakeEngine(respond: (request: InferenceRequest, fallback: string) => InferenceResult) {
  const stages: string[] = [];
  return {
    stages,
    async generate(request: InferenceRequest, fallback = "") {
      stages.push(request.stage);
      return respond(request, fallback);
    }
  };
}

const failing = (code: string) => (request: InferenceRequest, fallback: string): InferenceResult => ({
  text: fallback,
  source: "DETERMINISTIC",
  deterministicFallback: true,
  metric: metric(request, { source: "DETERMINISTIC", success: false, errorCode: code })
});

describe("InvestigationOrchestrator", () => {
  it("stops calling the model after a persistent failure and still reaches a conclusion", async () => {
    const engine = fakeEngine(failing("QUOTA_EXHAUSTED"));
    const { incident, events } = buildScenario("database");
    const result = await new InvestigationOrchestrator(engine).investigate({ incident, events, mode: "cloud", cloudConsent: true });

    expect(engine.stages).toEqual(["log-analysis"]);
    expect(result.ai).toEqual({ calls: 1, stoppedBy: "QUOTA_EXHAUSTED" });
    expect(result.stages.map((stage) => stage.stage)).toEqual(["log-analysis", "root-cause", "debugging", "recovery", "verification"]);
    expect(result.stages.every((stage) => stage.source === "DETERMINISTIC")).toBe(true);
    expect(result.hypotheses[0]).toMatchObject({ affectedService: "database", source: "deterministic" });
    expect(result.recovery).toMatchObject({ type: "restore-dependency", target: "database" });
  });

  it("keeps trying after a transient failure", async () => {
    const engine = fakeEngine(failing("REQUEST_TIMEOUT"));
    const { incident, events } = buildScenario("payment");
    await new InvestigationOrchestrator(engine).investigate({ incident, events, mode: "cloud", cloudConsent: true });
    expect(engine.stages).toEqual(["log-analysis", "root-cause", "recovery", "verification"]);
  });

  it("adopts evidence-backed AI hypotheses and drops invented evidence", async () => {
    const { incident, events } = buildScenario("database");
    const realId = events[0]!.id;
    const engine = fakeEngine((request) => ({
      text: JSON.stringify({
        summary: `${request.stage} done`,
        evidenceIds: [realId, "evt-invented"],
        actions: [],
        hypotheses:
          request.stage === "root-cause"
            ? [
                { affectedService: "Database", description: "PostgreSQL refused connections", supportingEvidenceIds: [realId], uncertainty: "low" },
                { affectedService: "gateway", description: "Unsupported guess", supportingEvidenceIds: ["evt-invented"], uncertainty: "low" }
              ]
            : []
      }),
      source: "IN_CLOUD",
      deterministicFallback: false,
      metric: metric(request)
    }));
    const result = await new InvestigationOrchestrator(engine).investigate({ incident, events, mode: "cloud", cloudConsent: true });
    const rootCause = result.stages.find((stage) => stage.stage === "root-cause");

    expect(rootCause?.source).toBe("IN_CLOUD");
    expect(rootCause?.evidenceIds).toEqual([realId]);
    expect(result.hypotheses[0]).toMatchObject({ affectedService: "database", source: "ai", uncertainty: "low" });
    expect(result.hypotheses.some((hypothesis) => hypothesis.affectedService === "gateway")).toBe(false);
    expect(result.stages.filter((stage) => stage.hypotheses.length)).toHaveLength(1);
    expect(result.stages.find((stage) => stage.stage === "verification")?.summary).toBe("verification done");
  });

  it("records unusable model output as a failed call", async () => {
    const engine = fakeEngine((request) => ({ text: "I think it is the database.", source: "ON_DEVICE", deterministicFallback: false, metric: metric(request, { source: "ON_DEVICE" }) }));
    const { incident, events } = buildScenario("network");
    const result = await new InvestigationOrchestrator(engine).investigate({ incident, events, mode: "private", cloudConsent: false });
    expect(result.metrics.every((item) => item.success === false && item.errorCode === "INVALID_OUTPUT")).toBe(true);
    expect(result.hypotheses[0]?.affectedService).toBe("inventory");
  });
});
