import type { Severity, TelemetryEvent } from "@incidentiq/contracts";
import { analyzeRootCause } from "@incidentiq/telemetry/root-cause";
import { describe, expect, it } from "vitest";
import { scoreRootCauseBenchmark, type BenchmarkObservation, type BenchmarkScenario } from "./root-cause.js";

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

type Line = readonly [offsetMs: number, service: string, severity: Severity, eventType: string, message: string];

// One failing checkout per scenario, in the order demo/runtime/src/service.mjs
// emits it. The scenario name is joined only after ranking, as the README requires.
const dockerTelemetry: Record<BenchmarkScenario, readonly Line[]> = {
  "database-outage": [
    [0, "inventory", "critical", "database_unavailable", "PostgreSQL connection failed: ECONNREFUSED database:5432"],
    [1, "payments", "critical", "database_unavailable", "PostgreSQL connection failed: ECONNREFUSED database:5432"],
    [2, "inventory", "error", "request_failed", "Database unavailable"],
    [3, "payments", "error", "request_failed", "Database unavailable"],
    [4, "orders", "error", "request_failed", "inventory returned HTTP 503"],
    [5, "gateway", "error", "request_failed", "orders returned HTTP 503"]
  ],
  "payment-latency": [
    [0, "payments", "warn", "latency_threshold", "Payment processing exceeded 1500ms threshold"],
    [8, "inventory", "info", "inventory_reserved", "Inventory reserved"],
    [1_500, "orders", "error", "request_failed", "The operation was aborted due to timeout"],
    [1_502, "gateway", "error", "request_failed", "orders returned HTTP 503"],
    [4_010, "payments", "info", "payment_authorized", "Synthetic payment authorized"]
  ],
  "payment-config": [
    [0, "payments", "error", "configuration_error", "Payment rejected: API_KEY=[REDACTED_SECRET_1] and customer=[REDACTED_EMAIL_1]"],
    [1, "payments", "error", "request_failed", "Payment provider configuration invalid"],
    [6, "inventory", "info", "inventory_reserved", "Inventory reserved"],
    [7, "orders", "error", "request_failed", "payments returned HTTP 503"],
    [8, "gateway", "error", "request_failed", "orders returned HTTP 503"]
  ],
  "dependency-failure": [
    [0, "inventory", "error", "dependency_unreachable", "Inventory could not reach database dependency: ECONNREFUSED"],
    [1, "inventory", "error", "request_failed", "Dependency unavailable"],
    [5, "payments", "info", "payment_authorized", "Synthetic payment authorized"],
    [6, "orders", "error", "request_failed", "inventory returned HTTP 503"],
    [7, "gateway", "error", "request_failed", "orders returned HTTP 503"]
  ]
};

function toEvents(scenarioIndex: number, lines: readonly Line[]): TelemetryEvent[] {
  return lines.map(([offsetMs, service, severity, eventType, message], index) => ({
    id: `bench-${scenarioIndex}-${index}`,
    timestamp: new Date(Date.parse("2026-11-29T00:00:00.000Z") + offsetMs).toISOString(),
    service,
    severity,
    message,
    eventType,
    traceId: `bench-trace-${scenarioIndex}`,
    metadata: { source: "docker-demo" }
  }));
}

describe("deterministic root-cause ranking on demo telemetry", () => {
  it("ranks the injected origin first for every Docker scenario", () => {
    const observations = Object.entries(dockerTelemetry).map(([scenario, lines], index): BenchmarkObservation => {
      const events = toEvents(index, lines);
      const analysis = analyzeRootCause(events);
      return {
        scenario: scenario as BenchmarkScenario,
        rankedServices: analysis.suspects.map((suspect) => suspect.service),
        supportingEvidenceIds: analysis.hypotheses.flatMap((hypothesis) => hypothesis.supportingEvidenceIds),
        observedEventIds: events.map((event) => event.id)
      };
    });
    const score = scoreRootCauseBenchmark(observations);
    expect(score).toMatchObject({ runs: 4, topOneCorrect: 4, topThreeCorrect: 4 });
    expect(score.validEvidenceReferences).toBe(score.totalEvidenceReferences);
  });
});
