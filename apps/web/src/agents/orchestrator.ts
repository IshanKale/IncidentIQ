import type { Evidence, Hypothesis } from "@incidentiq/contracts";
import { analyzeRootCause, type RootCauseAnalysis } from "@incidentiq/telemetry/root-cause";
import { deterministicSummary, HybridInferenceEngine } from "../inference/engine";
import type {
  InvestigationContext,
  InvestigationResult,
  InvestigationStage,
  StageConclusion
} from "../inference/types";
import { buildStageBatchPrompt, STAGE_BATCHES } from "./prompts";
import { parseBatchStageOutput } from "./schemas";

export class InvestigationOrchestrator {
  constructor(private readonly engine: HybridInferenceEngine, private readonly maxRequests = 2) {}

  async investigate(context: InvestigationContext, onProgress?: (progress: InvestigationProgress) => void): Promise<InvestigationResult> {
    const eventIds = new Set(context.events.map((event) => event.id));
    const evidence = buildEvidence(context);
    const analysis = analyzeRootCause(context.events);
    const stages: StageConclusion[] = [];
    const metrics = [];
    const batches = STAGE_BATCHES.slice(0, Math.max(1, Math.min(this.maxRequests, STAGE_BATCHES.length)));
    onProgress?.({ incidentId: context.incident.id, completedStages: 0, completedStageIds: [], activeStageIds: [...batches[0]!], totalStages: 5, requestIndex: 0, totalRequests: batches.length, state: "running" });

    for (const [requestIndex, batch] of batches.entries()) {
      const representativeStage = batch[0]!;
      const deterministic = batch.map((stage) => deterministicSummary(stage, context.events)).join("\n");
      const response = await this.engine.generate({
        incidentId: context.incident.id,
        stage: representativeStage,
        prompt: buildStageBatchPrompt(batch, context.incident, context.events, stages, context.mode),
        mode: context.mode,
        cloudConsent: context.cloudConsent
      }, deterministic);
      metrics.push(response.metric);
      const parsed = parseBatchStageOutput(response.text, batch);
      if (!parsed && response.metric.success) {
        response.metric.success = false;
        response.metric.errorCode = "MALFORMED_RESPONSE";
      }
      for (const stage of batch) {
        const stageOutput = parsed?.stages.find((output) => output.stage === stage);
        stages.push(stageOutput
          ? {
              stage,
              summary: stageOutput.summary,
              evidenceIds: stageOutput.evidenceIds.filter((id) => eventIds.has(id)),
              actions: stageOutput.actions,
              hypotheses: stageOutput.hypotheses.map((hypothesis) => validateHypothesisEvidence(hypothesis, eventIds)),
              source: response.source
            }
          : deterministicConclusion(stage, context, analysis));
      }
      onProgress?.({
        incidentId: context.incident.id,
        completedStages: stages.length,
        completedStageIds: stages.map((stage) => stage.stage),
        activeStageIds: [...(batches[requestIndex + 1] ?? [])],
        totalStages: 5,
        requestIndex: requestIndex + 1,
        totalRequests: batches.length,
        state: "running"
      });
    }

    const result = {
      incidentId: context.incident.id,
      stages,
      metrics,
      evidence,
      completed: stages.at(-1)?.stage === "verification"
    };
    onProgress?.({ incidentId: context.incident.id, completedStages: stages.length, completedStageIds: stages.map((stage) => stage.stage), activeStageIds: [], totalStages: 5, requestIndex: batches.length, totalRequests: batches.length, state: "complete" });
    return result;
  }
}

export interface InvestigationProgress {
  incidentId: string;
  completedStages: number;
  completedStageIds: InvestigationStage[];
  activeStageIds: InvestigationStage[];
  totalStages: number;
  requestIndex: number;
  totalRequests: number;
  state: "running" | "complete";
}

// Used when a model call fails or returns unusable output. The root-cause
// stage carries the ranked suspects so recovery still has a target.
function deterministicConclusion(stage: InvestigationStage, context: InvestigationContext, analysis: RootCauseAnalysis): StageConclusion {
  const base: StageConclusion = {
    stage,
    summary: deterministicSummary(stage, context.events),
    evidenceIds: context.events.filter((event) => event.severity === "critical" || event.severity === "error").slice(0, 10).map((event) => event.id),
    actions: ["Review linked evidence and collect missing dependency health data."],
    hypotheses: [],
    source: "DETERMINISTIC"
  };
  const lead = analysis.hypotheses[0];
  if (!lead) return base;
  if (stage === "root-cause") {
    return { ...base, summary: `${base.summary} Ranked origin: ${lead.description}`, evidenceIds: lead.supportingEvidenceIds, hypotheses: analysis.hypotheses };
  }
  if (stage === "recovery" && analysis.recovery) {
    const { type, target, reason } = analysis.recovery;
    return { ...base, actions: [`Approve ${type} on ${target}. ${reason}`] };
  }
  if (stage === "verification") return { ...base, actions: lead.verificationActions };
  return base;
}

function buildEvidence(context: InvestigationContext): Evidence[] {
  return context.events.map((event) => ({
    id: `evidence-${event.id}`,
    eventId: event.id,
    summary: `${event.service}: ${event.message.slice(0, 180)}`,
    deterministic: true
  }));
}

function validateHypothesisEvidence(hypothesis: Hypothesis, eventIds: Set<string>): Hypothesis {
  const supportingEvidenceIds = hypothesis.supportingEvidenceIds.filter((id) => eventIds.has(id));
  const contradictoryEvidenceIds = hypothesis.contradictoryEvidenceIds.filter((id) => eventIds.has(id));
  return {
    ...hypothesis,
    supportingEvidenceIds,
    contradictoryEvidenceIds,
    uncertainty: supportingEvidenceIds.length ? hypothesis.uncertainty : "unverified",
    source: "ai"
  };
}
