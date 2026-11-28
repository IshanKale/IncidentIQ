import type { Incident, TelemetryEvent } from "@incidentiq/contracts";
import { describe, expect, it } from "vitest";
import { applyRetention, classifySeverity, incidentMarkdown, isRecoveryAllowed, nextOfflineJobs, normalizeEvent, validateEvidence } from "./index.js";

const event: Omit<TelemetryEvent, "id"> = {
  timestamp: "2026-11-28T10:00:00Z",
  service: " Payments ",
  severity: "error",
  message: "timeout\u0000",
  eventType: "dependency_timeout",
  metadata: {}
};

describe("telemetry policies", () => {
  it("normalizes stable event IDs", () => {
    const first = normalizeEvent(event);
    const second = normalizeEvent(event);
    expect(first.id).toBe(second.id);
    expect(first.service).toBe("payments");
    expect(first.message).not.toContain("\u0000");
  });

  it("classifies deterministic severity", () => {
    expect(classifySeverity(503, 10)).toBe("error");
    expect(classifySeverity(200, 6_000)).toBe("warn");
    expect(classifySeverity(200, 20)).toBe("info");
  });

  it("requires approval and an allowlisted recovery pair", () => {
    expect(isRecoveryAllowed({ type: "reset-latency", target: "payments", approved: true })).toBe(true);
    expect(isRecoveryAllowed({ type: "reset-latency", target: "database", approved: true })).toBe(false);
    expect(isRecoveryAllowed({ type: "restore-service", target: "orders", approved: false })).toBe(false);
  });

  it("enforces age and count retention", () => {
    const now = Date.parse("2026-11-28T12:00:00Z");
    const items = [
      { timestamp: "2026-11-20T00:00:00Z", id: "old" },
      { timestamp: "2026-11-28T10:00:00Z", id: "one" },
      { timestamp: "2026-11-28T11:00:00Z", id: "two" }
    ];
    expect(applyRetention(items, 7, 1, now).map((item) => item.id)).toEqual(["two"]);
  });

  it("resumes only consented bounded offline jobs", () => {
    const jobs = [
      { id: "1", incidentId: "i", createdAt: "2026-11-28T00:00:00Z", attempts: 0, cloudConsentAtQueueTime: true },
      { id: "2", incidentId: "i", createdAt: "2026-11-28T00:00:00Z", attempts: 3, cloudConsentAtQueueTime: true },
      { id: "3", incidentId: "i", createdAt: "2026-11-28T00:00:00Z", attempts: 0, cloudConsentAtQueueTime: false }
    ];
    expect(nextOfflineJobs(jobs, true, true).map((job) => job.id)).toEqual(["1"]);
    expect(nextOfflineJobs(jobs, false, true)).toEqual([]);
    expect(nextOfflineJobs(jobs, true, false)).toEqual([]);
  });

  it("marks hypotheses without valid evidence unverified", () => {
    const incident = sampleIncident();
    const checked = validateEvidence(incident);
    expect(checked.hypotheses[0]?.uncertainty).toBe("unverified");
    expect(incidentMarkdown(incident)).toContain("No matching event");
  });
});

function sampleIncident(): Incident {
  return {
    id: "inc-1",
    title: "Database unavailable",
    severity: "critical",
    status: "investigating",
    createdAt: "2026-11-28T10:00:00Z",
    affectedServices: ["database"],
    eventIds: ["evt-1"],
    source: "hosted-replay",
    evidence: [{ id: "e-1", eventId: "evt-1", summary: "No matching event", deterministic: true }],
    hypotheses: [{
      id: "h-1",
      description: "Database failed",
      affectedService: "database",
      supportingEvidenceIds: ["missing"],
      contradictoryEvidenceIds: [],
      severity: "critical",
      uncertainty: "low",
      verificationActions: ["Check health"],
      alternatives: [],
      source: "ai"
    }]
  };
}
