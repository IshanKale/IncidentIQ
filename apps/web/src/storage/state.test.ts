import { describe, expect, it } from "vitest";
import type { Incident, InferenceMetric } from "@incidentiq/contracts";
import type { InvestigationResult } from "../inference/types";
import type { AppSettings } from "../types";
import { applyInvestigationResult, mergeCollectorIncidents, mergeMetrics, shouldQueueInvestigation } from "./state";

const incident = (overrides: Partial<Incident> = {}): Incident => ({
  id: "incident-1",
  title: "Failure",
  severity: "error",
  status: "investigating",
  createdAt: "2026-01-01T00:00:00.000Z",
  affectedServices: ["orders"],
  eventIds: ["event-1"],
  evidence: [],
  hypotheses: [],
  source: "connected",
  ...overrides
});

const metric = (id: string, errorCode?: string): InferenceMetric => ({
  id,
  incidentId: "incident-1",
  stage: "log-analysis",
  source: errorCode ? "DETERMINISTIC" : "IN_CLOUD",
  durationMs: 10,
  success: !errorCode,
  timestamp: `2026-01-01T00:00:0${id}.000Z`,
  redactedFieldCount: 0,
  ...(errorCode ? { errorCode } : {})
});

const settings: AppSettings = {
  inferenceMode: "hybrid",
  cloudConsent: true,
  retentionDays: 7,
  collectorUrl: "http://localhost:8787",
  theme: "dark",
  outageSurvivalMode: false
};

describe("persisted state merging", () => {
  it("preserves local hypotheses and resolution during collector refresh", () => {
    const local = incident({ status: "resolved", resolvedAt: "2026-01-01T01:00:00.000Z", hypotheses: [{
      id: "hypothesis-1", description: "Database", affectedService: "database", supportingEvidenceIds: [],
      contradictoryEvidenceIds: [], severity: "error", uncertainty: "unverified", verificationActions: [], alternatives: [], source: "ai"
    }] });
    const merged = mergeCollectorIncidents([local], [incident()])[0]!;
    expect(merged.status).toBe("resolved");
    expect(merged.hypotheses).toEqual(local.hypotheses);
  });

  it("deduplicates metrics while keeping the latest 500", () => {
    expect(mergeMetrics([metric("1")], [metric("1"), metric("2")]).map((item) => item.id)).toEqual(["1", "2"]);
  });

  it("applies generated hypotheses and advances investigating incidents", () => {
    const hypothesis = {
      id: "hypothesis-1", description: "Database", affectedService: "database", supportingEvidenceIds: [],
      contradictoryEvidenceIds: [], severity: "error" as const, uncertainty: "unverified" as const,
      verificationActions: [], alternatives: [], source: "ai" as const
    };
    const outcome = { incidentId: "incident-1", evidence: [], metrics: [], completed: true, stages: [{
      stage: "root-cause" as const, summary: "Database", evidenceIds: [], actions: [], hypotheses: [hypothesis], source: "IN_CLOUD" as const
    }] } satisfies InvestigationResult;
    const updated = applyInvestigationResult(incident(), outcome);
    expect(updated.status).toBe("identified");
    expect(updated.hypotheses).toEqual([hypothesis]);
  });

  it("queues transient failures and outage enhancements but never quota retries", () => {
    const outcome = (errorCode: string): InvestigationResult => ({
      incidentId: "incident-1", evidence: [], completed: false, stages: [], metrics: [metric("1", errorCode)]
    });
    expect(shouldQueueInvestigation(outcome("NETWORK_UNAVAILABLE"), settings)).toBe(true);
    expect(shouldQueueInvestigation(outcome("QUOTA_EXHAUSTED"), settings)).toBe(false);
    expect(shouldQueueInvestigation(outcome("QUOTA_EXHAUSTED"), { ...settings, outageSurvivalMode: true })).toBe(true);
  });
});
