import { describe, expect, it } from "vitest";
import { scoreRootCauseBenchmark, type BenchmarkObservation } from "./root-cause.js";

describe("root-cause benchmark evaluator", () => {
  it("scores ranked origins and rejects fabricated evidence references", () => {
    const evaluatorFixture: BenchmarkObservation[] = [
      { scenario: "database-outage", rankedServices: ["PostgreSQL"], supportingEvidenceIds: ["db-1", "missing"], observedEventIds: ["db-1", "order-1"] },
      { scenario: "payment-latency", rankedServices: ["orders", "payment-service"], supportingEvidenceIds: ["pay-1"], observedEventIds: ["pay-1"] },
      { scenario: "dependency-failure", rankedServices: ["inventory-service"], supportingEvidenceIds: ["inv-1"], observedEventIds: ["inv-1"] }
    ];
    expect(scoreRootCauseBenchmark(evaluatorFixture)).toEqual({
      runs: 3,
      topOneCorrect: 2,
      topThreeCorrect: 3,
      topOneAccuracy: 2 / 3,
      topThreeAccuracy: 1,
      validEvidenceReferences: 3,
      totalEvidenceReferences: 4
    });
  });

  it("does not invent a score for an empty run", () => {
    expect(scoreRootCauseBenchmark([]).topOneAccuracy).toBe(0);
  });
});
