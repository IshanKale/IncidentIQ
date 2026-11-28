import { z } from "zod";
import type { Hypothesis, Severity } from "@incidentiq/contracts";
import type { InvestigationStage } from "../inference/types";

/**
 * What a model is asked to return. It is deliberately smaller than the
 * `Hypothesis` contract: IDs, severity, and provenance are assigned locally, so
 * a model cannot forge them and a missing field does not discard a whole stage.
 */
const aiHypothesisSchema = z.object({
  affectedService: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(1_000),
  supportingEvidenceIds: z.array(z.string()).max(20).catch([]),
  contradictoryEvidenceIds: z.array(z.string()).max(20).catch([]),
  uncertainty: z.enum(["low", "medium", "high"]).catch("high"),
  alternatives: z.array(z.string().max(300)).max(5).catch([]),
  verificationActions: z.array(z.string().max(300)).max(8).catch([])
});

export const stageOutputSchema = z.object({
  summary: z.string().trim().min(1).max(4_000),
  evidenceIds: z.array(z.string()).max(30).catch([]),
  actions: z.array(z.string().max(500)).max(12).catch([]),
  hypotheses: z.array(aiHypothesisSchema).max(5).catch([])
});
export type StageOutput = z.infer<typeof stageOutputSchema>;

const stringArray = (maxItems: number) => ({ type: "array", items: { type: "string" }, maxItems });

/** JSON Schema passed to Firebase as `responseJsonSchema` and to Gemini Nano as `responseConstraint`. */
export const STAGE_OUTPUT_JSON_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    evidenceIds: stringArray(30),
    actions: stringArray(12),
    hypotheses: {
      type: "array",
      maxItems: 5,
      items: {
        type: "object",
        properties: {
          affectedService: { type: "string" },
          description: { type: "string" },
          supportingEvidenceIds: stringArray(20),
          contradictoryEvidenceIds: stringArray(20),
          uncertainty: { type: "string", enum: ["low", "medium", "high"] },
          alternatives: stringArray(5),
          verificationActions: stringArray(8)
        },
        required: ["affectedService", "description", "supportingEvidenceIds", "uncertainty"]
      }
    }
  },
  required: ["summary", "evidenceIds", "actions", "hypotheses"]
} as const;

export function parseStageOutput(text: string): StageOutput | null {
  const candidate = extractJson(text);
  if (!candidate) return null;
  try {
    const parsed = stageOutputSchema.safeParse(JSON.parse(candidate));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Converts model hypotheses into contract hypotheses. Evidence IDs that do not
 * exist in the incident are dropped, and a hypothesis left with no supporting
 * evidence is marked unverified rather than trusted.
 */
export function toContractHypotheses(
  output: StageOutput,
  stage: InvestigationStage,
  eventIds: ReadonlySet<string>,
  severity: Severity
): Hypothesis[] {
  return output.hypotheses.map((hypothesis, index) => {
    const supportingEvidenceIds = hypothesis.supportingEvidenceIds.filter((id) => eventIds.has(id));
    return {
      id: `ai-${stage}-${index + 1}`,
      description: hypothesis.description,
      affectedService: hypothesis.affectedService.toLowerCase(),
      supportingEvidenceIds,
      contradictoryEvidenceIds: hypothesis.contradictoryEvidenceIds.filter((id) => eventIds.has(id)),
      severity,
      uncertainty: supportingEvidenceIds.length ? hypothesis.uncertainty : "unverified",
      verificationActions: hypothesis.verificationActions,
      alternatives: hypothesis.alternatives,
      source: "ai"
    };
  });
}

function extractJson(text: string): string | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/iu.exec(text)?.[1];
  const source = fenced ?? text;
  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");
  return start >= 0 && end > start ? source.slice(start, end + 1) : null;
}
