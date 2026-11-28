import { describe, expect, it } from "vitest";
import { parseBatchStageOutput, parseStageOutput } from "./schemas";

describe("parseStageOutput", () => {
  it("parses fenced structured output", () => {
    const parsed = parseStageOutput('```json\n{"summary":"Database unavailable","evidenceIds":["evt-1"],"actions":[],"hypotheses":[]}\n```');
    expect(parsed?.evidenceIds).toEqual(["evt-1"]);
  });

  it("fails closed on malformed output", () => {
    expect(parseStageOutput("not json")).toBeNull();
  });

  it("requires every requested stage exactly once", () => {
    const text = JSON.stringify({ stages: [
      { stage: "log-analysis", summary: "Patterns", evidenceIds: [], actions: [], hypotheses: [] },
      { stage: "root-cause", summary: "Cause", evidenceIds: [], actions: [], hypotheses: [] }
    ] });
    expect(parseBatchStageOutput(text, ["log-analysis", "root-cause"])?.stages).toHaveLength(2);
    expect(parseBatchStageOutput(text, ["log-analysis", "verification"])).toBeNull();
  });
});
