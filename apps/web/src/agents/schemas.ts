import { z } from "zod";
import { hypothesisSchema } from "@incidentiq/contracts";

export const stageOutputSchema = z.object({
  summary: z.string().min(1).max(4_000),
  evidenceIds: z.array(z.string()).max(30).default([]),
  actions: z.array(z.string().max(500)).max(12).default([]),
  hypotheses: z.array(hypothesisSchema).max(8).default([])
});
export type StageOutput = z.infer<typeof stageOutputSchema>;

export function parseStageOutput(text: string): StageOutput | null {
  const candidate = extractJson(text);
  if (!candidate) return null;
  try {
    return stageOutputSchema.parse(JSON.parse(candidate));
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
