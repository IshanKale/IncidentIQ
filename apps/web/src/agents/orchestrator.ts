import type { Evidence, Hypothesis, InferenceMetric } from "@incidentiq/contracts";
import { analyzeRootCause, proposeRecovery, type RootCauseAnalysis } from "@incidentiq/telemetry/root-cause";
import { deterministicConclusion } from "../inference/deterministic";
import { PERSISTENT_ERRORS, type HybridInferenceEngine } from "../inference/engine";
import type { InvestigationContext, InvestigationResult, InvestigationStage, StageConclusion } from "../inference/types";
import { buildStagePrompt } from "./prompts";
import { parseStageOutput, toContractHypotheses } from "./schemas";

type Generator = Pick<HybridInferenceEngine, "generate">;

/**
 * Runs the bounded five-stage investigation. The deterministic root-cause
 * analysis runs first and is the fallback for every stage. Once a model call
 * fails for a reason that will not change mid-investigation (quota, App Check,
 * offline, no consent), the remaining stages skip the model, so a broken
 * configuration costs one request instead of five.
 */
export class InvestigationOrchestrator {
  constructor(
    private readonly engine: Generator,
    private readonly maxRequests = 5
  ) {}

  async investigate(context: InvestigationContext): Promise<InvestigationResult> {
    const eventIds = new Set(context.events.map((event) => event.id));
    const analysis = analyzeRootCause(context.events);
    const stages: StageConclusion[] = [];
    const metrics: InferenceMetric[] = [];
    let hypotheses = analysis.hypotheses;
    let stoppedBy: string | undefined;
    let calls = 0;

    for (const stage of planStages(context)) {
      const fallback = deterministicConclusion(stage, analysis, context.events, hypotheses);
      if (stoppedBy || calls >= this.maxRequests) {
        stages.push(fallback);
        continue;
      }

      const response = await this.engine.generate(
        {
          incidentId: context.incident.id,
          stage,
          prompt: buildStagePrompt(stage, context.incident, context.events, stages, analysis),
          mode: context.mode,
          cloudConsent: context.cloudConsent
        },
        fallback.summary
      );
      calls += 1;
      const output = response.deterministicFallback ? null : parseStageOutput(response.text);
      metrics.push(
        output || response.deterministicFallback ? response.metric : { ...response.metric, success: false, errorCode: "INVALID_OUTPUT" }
      );
      if (!output) {
        const code = response.metric.errorCode;
        if (code && PERSISTENT_ERRORS.has(code)) stoppedBy = code;
        stages.push(fallback);
        continue;
      }

      const proposed = toContractHypotheses(output, stage, eventIds, context.incident.severity);
      const verified = proposed.filter((hypothesis) => hypothesis.uncertainty !== "unverified");
      if ((stage === "root-cause" || stage === "verification") && verified.length) {
        hypotheses = mergeHypotheses(verified, analysis.hypotheses);
      }
      stages.push({
        stage,
        summary: output.summary,
        evidenceIds: output.evidenceIds.filter((id) => eventIds.has(id)),
        actions: output.actions,
        hypotheses: proposed,
        source: response.source
      });
    }

    // Callers collect hypotheses from every stage, so the final list is kept
    // on the root-cause stage only.
    for (const stage of stages) stage.hypotheses = stage.stage === "root-cause" ? hypotheses : [];

    return {
      incidentId: context.incident.id,
      stages,
      metrics,
      evidence: buildEvidence(context),
      completed: stages.at(-1)?.stage === "verification",
      hypotheses,
      recovery: recoveryFor(hypotheses[0], analysis, context),
      ai: { calls, stoppedBy }
    };
  }
}

function planStages(context: InvestigationContext): InvestigationStage[] {
  const thorough = context.events.length > 5 || context.incident.severity === "critical";
  return thorough
    ? ["log-analysis", "root-cause", "debugging", "recovery", "verification"]
    : ["log-analysis", "root-cause", "recovery", "verification"];
}

/** Evidence-backed AI hypotheses lead; deterministic ones for other services remain as alternatives. */
function mergeHypotheses(ai: Hypothesis[], deterministic: Hypothesis[]): Hypothesis[] {
  const covered = new Set(ai.map((hypothesis) => hypothesis.affectedService));
  return [...ai, ...deterministic.filter((hypothesis) => !covered.has(hypothesis.affectedService))].slice(0, 5);
}

function recoveryFor(lead: Hypothesis | undefined, analysis: RootCauseAnalysis, context: InvestigationContext) {
  if (!lead) return undefined;
  if (lead.affectedService === analysis.hypotheses[0]?.affectedService) return analysis.recovery;
  const suspect = analysis.suspects.find((item) => item.service === lead.affectedService);
  const failures = context.events.filter((event) => analysis.failureEventIds.includes(event.id));
  return proposeRecovery(suspect, failures);
}

function buildEvidence(context: InvestigationContext): Evidence[] {
  return context.events.map((event) => ({
    id: `evidence-${event.id}`,
    eventId: event.id,
    summary: `${event.service}: ${event.message.slice(0, 180)}`,
    deterministic: true
  }));
}
