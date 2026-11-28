import type { Severity, TelemetryEvent } from "@incidentiq/contracts";
import { describe, expect, it } from "vitest";
import { isRecoveryAllowed } from "@incidentiq/telemetry";
import { analyzeRootCause } from "@incidentiq/telemetry/root-cause";

let sequence = 0;
function at(offsetMs: number, service: string, severity: Severity, eventType: string, message: string): TelemetryEvent {
  sequence += 1;
  return {
    id: `evt-${sequence}`,
    timestamp: new Date(Date.parse("2026-11-28T10:00:00.000Z") + offsetMs).toISOString(),
    service,
    severity,
    message,
    eventType,
    traceId: "trace-1",
    metadata: {}
  };
}

// The sequences below mirror what demo/runtime/src/service.mjs emits for each
// scenario, so the analysis is checked against the real failure shapes.
describe("analyzeRootCause", () => {
  it("names the database when every dependent reports it unreachable", () => {
    const analysis = analyzeRootCause([
      at(0, "payments", "critical", "database_unavailable", "PostgreSQL connection failed: ECONNREFUSED database:5432"),
      at(1, "inventory", "critical", "database_unavailable", "PostgreSQL connection failed: ECONNREFUSED database:5432"),
      at(2, "payments", "error", "request_failed", "Database unavailable"),
      at(3, "inventory", "error", "request_failed", "Database unavailable"),
      at(4, "orders", "error", "request_failed", "inventory returned HTTP 503"),
      at(5, "gateway", "error", "request_failed", "orders returned HTTP 503")
    ]);
    const [top] = analysis.suspects;
    expect(top).toMatchObject({ service: "database", role: "origin", failureCount: 0, blamedBy: ["payments", "inventory"] });
    expect(analysis.suspects.filter((suspect) => suspect.role === "origin").map((suspect) => suspect.service)).toEqual(["database"]);
    expect(analysis.hypotheses[0]).toMatchObject({ affectedService: "database", uncertainty: "low", source: "deterministic" });
    expect(analysis.recovery).toEqual({ type: "restore-dependency", target: "database", reason: expect.any(String) });
  });

  it("separates a broken caller from a healthy dependency it cannot reach", () => {
    const analysis = analyzeRootCause([
      at(0, "inventory", "error", "dependency_unreachable", "Inventory could not reach database dependency: ECONNREFUSED"),
      at(1, "inventory", "error", "request_failed", "Dependency unavailable"),
      at(5, "payments", "info", "payment_authorized", "Synthetic payment authorized"),
      at(6, "orders", "error", "request_failed", "inventory returned HTTP 503"),
      at(7, "gateway", "error", "request_failed", "orders returned HTTP 503")
    ]);
    const database = analysis.suspects.find((suspect) => suspect.service === "database");
    expect(analysis.suspects[0]).toMatchObject({ service: "inventory", role: "origin" });
    expect(database?.reachableFrom).toEqual(["payments"]);
    expect(analysis.hypotheses.find((hypothesis) => hypothesis.affectedService === "database")?.contradictoryEvidenceIds).toHaveLength(1);
    expect(analysis.recovery).toMatchObject({ type: "restore-dependency", target: "inventory" });
  });

  it("follows a latency warning through timeouts that name no service", () => {
    const analysis = analyzeRootCause([
      at(0, "payments", "warn", "latency_threshold", "Payment processing exceeded 1500ms threshold"),
      at(1, "inventory", "info", "inventory_reserved", "Inventory reserved"),
      at(1_500, "orders", "error", "request_failed", "The operation was aborted due to timeout"),
      at(1_501, "gateway", "error", "request_failed", "orders returned HTTP 503")
    ]);
    expect(analysis.suspects[0]).toMatchObject({ service: "payments", role: "origin" });
    expect(analysis.recovery).toMatchObject({ type: "reset-latency", target: "payments" });
  });

  it("proposes clearing a configuration failure", () => {
    const analysis = analyzeRootCause([
      at(0, "payments", "error", "configuration_error", "Payment rejected: API_KEY=[REDACTED_SECRET_1]"),
      at(1, "payments", "error", "request_failed", "Payment provider configuration invalid"),
      at(2, "orders", "error", "request_failed", "payments returned HTTP 503"),
      at(3, "gateway", "error", "request_failed", "orders returned HTTP 503")
    ]);
    expect(analysis.suspects[0]).toMatchObject({ service: "payments", blamedBy: ["orders"] });
    expect(analysis.recovery).toMatchObject({ type: "clear-config-failure", target: "payments" });
    expect(analysis.patterns[0]).toMatchObject({ eventType: "request_failed", count: 3, services: ["payments", "orders", "gateway"] });
  });

  it("only proposes allowlisted actions", () => {
    const analysis = analyzeRootCause([at(0, "gateway", "error", "request_failed", "TLS handshake failed")]);
    expect(analysis.suspects[0]?.service).toBe("gateway");
    expect(analysis.recovery).toBeUndefined();

    const proposal = analyzeRootCause([at(0, "inventory", "error", "request_failed", "Disk full")]).recovery;
    expect(proposal && isRecoveryAllowed({ ...proposal, approved: true })).toBe(true);
  });

  it("uses dependencies declared in event metadata", () => {
    const event = at(0, "checkout", "error", "request_failed", "cache unavailable");
    event.metadata = { dependencies: ["cache"] };
    const analysis = analyzeRootCause([event]);
    expect(analysis.suspects[0]).toMatchObject({ service: "cache", role: "origin", blamedBy: ["checkout"] });
  });

  it("returns nothing to rank for healthy telemetry", () => {
    const analysis = analyzeRootCause([at(0, "gateway", "info", "health", "Health check passed in 12ms")]);
    expect(analysis).toMatchObject({ suspects: [], hypotheses: [], recovery: undefined });
  });
});
