import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Incident, TelemetryEvent } from "@incidentiq/contracts";
import type { InvestigationResult } from "../inference/types";
import { clearLocalData, enforceRetention, loadHistory, loadSettings, persistIncident, persistInvestigation, persistSettings, resetDatabaseForTests } from "./db";

const now = Date.parse("2026-11-28T12:00:00.000Z");

function event(id: string, timestamp: string): TelemetryEvent {
  return { id, timestamp, service: "payments", severity: "error", message: id, eventType: "e", metadata: {} };
}

function incident(id: string, source: Incident["source"], createdAt: string, eventIds: string[]): Incident {
  return { id, title: id, severity: "error", status: "investigating", createdAt, affectedServices: ["payments"], eventIds, evidence: [], hypotheses: [], source };
}

function investigation(incidentId: string): InvestigationResult {
  const metric = { id: `m-${incidentId}`, incidentId, stage: "log-analysis" as const, source: "DETERMINISTIC" as const, durationMs: 1, success: false, timestamp: "2026-11-28T11:00:00.000Z", redactedFieldCount: 0 };
  // Partial on purpose: storage treats results as opaque records keyed by incidentId.
  return { incidentId, stages: [], metrics: [metric], evidence: [], completed: true } as Partial<InvestigationResult> as InvestigationResult;
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
afterEach(async () => {
  await resetDatabaseForTests();
});

describe("IndexedDB storage", () => {
  it("restores history for one telemetry source only", async () => {
    await persistIncident(incident("replay", "hosted-replay", "2026-11-28T11:00:00.000Z", ["e1"]), [event("e1", "2026-11-28T11:00:00.000Z")]);
    await persistIncident(incident("live", "connected", "2026-11-28T11:00:01.000Z", ["e2"]), [event("e2", "2026-11-28T11:00:01.000Z")]);
    await persistInvestigation(investigation("replay"));
    await persistInvestigation(investigation("live"));

    const history = await loadHistory("hosted-replay");
    expect(history.incidents.map((item) => item.id)).toEqual(["replay"]);
    expect(history.events.map((item) => item.id)).toEqual(["e1"]);
    expect(history.investigations.map((item) => item.incidentId)).toEqual(["replay"]);
    expect(history.metrics.map((item) => item.incidentId)).toEqual(["replay"]);
  });

  it("deletes records older than the retention window", async () => {
    await persistIncident(incident("old", "hosted-replay", "2026-11-20T00:00:00.000Z", ["old-e"]), [event("old-e", "2026-11-20T00:00:00.000Z")]);
    await persistInvestigation(investigation("old"));
    await persistIncident(incident("new", "hosted-replay", "2026-11-28T11:00:00.000Z", ["new-e"]), [event("new-e", "2026-11-28T11:00:00.000Z")]);

    await enforceRetention(7, now);
    const history = await loadHistory("hosted-replay");
    expect(history.incidents.map((item) => item.id)).toEqual(["new"]);
    expect(history.events.map((item) => item.id)).toEqual(["new-e"]);
    expect(history.investigations).toEqual([]);
  });

  it("clears incident data but keeps settings", async () => {
    await persistSettings({ inferenceMode: "private", cloudConsent: false, retentionDays: 1, collectorUrl: "http://x", theme: "dark" });
    await persistIncident(incident("a", "hosted-replay", "2026-11-28T11:00:00.000Z", []), []);
    await clearLocalData();
    expect((await loadHistory("hosted-replay")).incidents).toEqual([]);
    expect((await loadSettings())?.inferenceMode).toBe("private");
  });
});
