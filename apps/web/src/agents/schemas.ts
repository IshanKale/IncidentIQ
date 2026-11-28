import { z } from "zod";
import { hypothesisSchema } from "@incidentiq/contracts";
import type { InvestigationStage } from "../inference/types";

const investigationStageSchema = z.enum([
  "log-analysis",
  "root-cause",
  "debugging",
  "recovery",
  "verification"
]);

export const stageOutputSchema = z.object({
  summary: z.string().min(1).max(4_000),
  evidenceIds: z.array(z.string()).max(30).default([]),
  actions: z.array(z.string().max(500)).max(12).default([]),
  hypotheses: z.array(hypothesisSchema).max(8).default([])
});
export type StageOutput = z.infer<typeof stageOutputSchema>;

export const batchStageOutputSchema = z.object({
  stages: z.array(stageOutputSchema.extend({ stage: investigationStageSchema })).min(1).max(4)
});
export type BatchStageOutput = z.infer<typeof batchStageOutputSchema>;

export function parseStageOutput(text: string): StageOutput | null {
  const candidate = extractJson(text);
  if (!candidate) return null;
  try {
    return stageOutputSchema.parse(JSON.parse(candidate));
  } catch {
    return null;
  }
}

export function parseBatchStageOutput(text: string, expectedStages: InvestigationStage[]): BatchStageOutput | null {
  const candidate = extractJson(text);
  if (!candidate) return null;
  try {
    const parsed = batchStageOutputSchema.parse(JSON.parse(candidate));
    const expected = new Set(expectedStages);
    const unique = new Set(parsed.stages.map((stage) => stage.stage));
    return parsed.stages.length === expected.size && unique.size === expected.size && parsed.stages.every((stage) => expected.has(stage.stage))
      ? parsed
      : null;
  } catch {
    return null;
  }
}

function extractJson(text: string): string | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)?.[1];
  const source = fenced ?? text;
  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");
  return start >= 0 && end > start ? source.slice(start, end + 1) : null;
}
