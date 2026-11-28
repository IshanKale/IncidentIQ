import type { Evidence, Hypothesis } from "@incidentiq/contracts";
import { deterministicSummary, HybridInferenceEngine } from "../inference/engine";
import type {
  InvestigationContext,
  InvestigationResult,
  InvestigationStage,
  StageConclusion
} from "../inference/types";
import { buildStagePrompt } from "./prompts";
import { parseStageOutput } from "./schemas";

const ALL_STAGES: InvestigationStage[] = [
  "log-analysis",
  "root-cause",
  "debugging",
  "recovery",
  "verification"
];

export class InvestigationOrchestrator {
  constructor(private readonly engine: HybridInferenceEngine, private readonly maxRequests = 5) {}

  async investigate(context: InvestigationContext): Promise<InvestigationResult> {
    const eventIds = new Set(context.events.map((event) => event.id));
    const evidence = buildEvidence(context);
    const stages: StageConclusion[] = [];
    const metrics = [];
    const plan = chooseStages(context.events.length, context.incident.severity).slice(0, this.maxRequests);

    for (const stage of plan) {
      const deterministic = deterministicSummary(stage, context.events);
      const response = await this.engine.generate({
        incidentId: context.incident.id,
        stage,
        prompt: buildStagePrompt(stage, context.incident, context.events, stages),
        mode: context.mode,
        cloudConsent: context.cloudConsent
      }, deterministic);
      metrics.push(response.metric);
      const parsed = parseStageOutput(response.text);
      stages.push(parsed
        ? {
            stage,
            summary: parsed.summary,
            evidenceIds: parsed.evidenceIds.filter((id) => eventIds.has(id)),
            actions: parsed.actions,
            hypotheses: parsed.hypotheses.map((hypothesis) => validateHypothesisEvidence(hypothesis, eventIds)),
            source: response.source
          }
        : {
            stage,
            summary: deterministic,
            evidenceIds: context.events.filter((event) => event.severity === "critical" || event.severity === "error").slice(0, 10).map((event) => event.id),
            actions: ["Review linked evidence and collect missing dependency health data."],
            hypotheses: [],
            source: "DETERMINISTIC"
          });
    }

    return {
      incidentId: context.incident.id,
      stages,
      metrics,
      evidence,
      completed: stages.at(-1)?.stage === "verification"
    };
  }
}

function chooseStages(eventCount: number, severity: string): InvestigationStage[] {
  if (eventCount <= 5 && severity !== "critical") return ["log-analysis", "recovery", "verification"];
  return ALL_STAGES;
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
