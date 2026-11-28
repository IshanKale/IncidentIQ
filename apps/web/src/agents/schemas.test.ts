import { describe, expect, it } from "vitest";
import { parseStageOutput } from "./schemas";

describe("parseStageOutput", () => {
  it("parses fenced structured output", () => {
    const parsed = parseStageOutput('```json\n{"summary":"Database unavailable","evidenceIds":["evt-1"],"actions":[],"hypotheses":[]}\n```');
    expect(parsed?.evidenceIds).toEqual(["evt-1"]);
  });

  it("fails closed on malformed output", () => {
    expect(parseStageOutput("not json")).toBeNull();
  });
});
