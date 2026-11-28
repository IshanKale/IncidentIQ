import "fake-indexeddb/auto";
import { act, renderHook } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Incident, TelemetryEvent } from "@incidentiq/contracts";
import { buildScenario } from "../data/demo";
import type { InvestigationResult } from "../inference/types";
import { recoveryTarget } from "../recovery/target";
import { loadSettings, persistSettings, resetDatabaseForTests } from "../storage/db";
import { investigationEvents, MAX_WAIT_MS, SETTLE_MS, useAutoInvestigation, withHypotheses } from "./investigations";
import { replayServiceHealth } from "./replay";
import { DEFAULT_SETTINGS, normalizeSettings, useSettings } from "./settings";

function event(id: string, traceId: string | undefined, severity: TelemetryEvent["severity"] = "error"): TelemetryEvent {
  return { id, timestamp: "2026-11-28T10:00:00.000Z", service: "payments", severity, message: id, eventType: "e", metadata: {}, ...(traceId ? { traceId } : {}) };
}

function incident(overrides: Partial<Incident> = {}): Incident {
  return {
    id: "inc-1",
    title: "t",
    severity: "error",
    status: "investigating",
    createdAt: "2026-11-28T10:00:00.000Z",
    affectedServices: ["payments"],
    eventIds: ["a"],
    evidence: [],
    hypotheses: [],
    source: "connected",
    ...overrides
  };
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
afterEach(async () => {
  vi.useRealTimers();
  await resetDatabaseForTests();
});

describe("settings", () => {
  it("keeps valid stored fields and replaces invalid ones", () => {
    expect(normalizeSettings({ inferenceMode: "private", retentionDays: 3, cloudConsent: true })).toEqual({
      ...DEFAULT_SETTINGS,
      inferenceMode: "private",
      cloudConsent: true
    });
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
  });

  it("loads saved settings before writing, so defaults never overwrite them", async () => {
    await persistSettings({ ...DEFAULT_SETTINGS, cloudConsent: true, inferenceMode: "cloud" });
    const { result } = renderHook(() => useSettings());
    await vi.waitFor(() => expect(result.current[0].inferenceMode).toBe("cloud"));
    expect((await loadSettings())?.cloudConsent).toBe(true);
  });
});

describe("investigation context", () => {
  it("adds events that share a trace with the incident", () => {
    const events = [event("a", "t1"), event("b", "t1", "info"), event("c", "t2"), event("d", undefined)];
    expect(investigationEvents(incident(), events).map((item) => item.id)).toEqual(["a", "b"]);
  });

  it("overlays investigation hypotheses onto incidents that are refreshed from the collector", () => {
    const hypothesis = { id: "h", description: "d", affectedService: "database", supportingEvidenceIds: [], contradictoryEvidenceIds: [], severity: "error" as const, uncertainty: "low" as const, verificationActions: [], alternatives: [], source: "ai" as const };
    const result = { incidentId: "inc-1", stages: [{ stage: "root-cause", summary: "", evidenceIds: [], actions: [], hypotheses: [hypothesis], source: "IN_CLOUD" }], metrics: [], evidence: [], completed: true } as unknown as InvestigationResult;
    const [merged] = withHypotheses([incident()], new Map([["inc-1", result]]));
    expect(merged?.hypotheses).toEqual([hypothesis]);
    expect(recoveryTarget(merged!)).toBe("database");
  });

  it("waits for a connected incident to settle and bounds re-runs", async () => {
    vi.useFakeTimers();
    const run = vi.fn(async () => undefined);
    const events = [event("a", "t1"), event("b", "t1"), event("c", "t1")];
    const { rerender } = renderHook(({ incidents }) => useAutoInvestigation(true, incidents, events, run), {
      initialProps: { incidents: [incident({ eventIds: ["a"] })] }
    });
    rerender({ incidents: [incident({ eventIds: ["a", "b"] })] });
    await act(async () => vi.advanceTimersByTime(SETTLE_MS));
    expect(run).toHaveBeenCalledTimes(1);

    rerender({ incidents: [incident({ eventIds: ["a", "b", "c"] })] });
    await act(async () => vi.advanceTimersByTime(SETTLE_MS));
    expect(run).toHaveBeenCalledTimes(2);

    rerender({ incidents: [incident({ eventIds: ["a", "b", "c", "d", "e", "f"] })] });
    await act(async () => vi.advanceTimersByTime(SETTLE_MS));
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("still investigates an incident that never stops growing", async () => {
    vi.useFakeTimers();
    const run = vi.fn(async () => undefined);
    const ids: string[] = [];
    const { rerender } = renderHook(({ incidents }) => useAutoInvestigation(true, incidents, [], run), {
      initialProps: { incidents: [incident({ eventIds: ["e0"] })] }
    });
    // One new event per second, as the Docker traffic service produces.
    for (let second = 1; second <= MAX_WAIT_MS / 1_000; second += 1) {
      ids.push(`e${second}`);
      rerender({ incidents: [incident({ eventIds: ["e0", ...ids] })] });
      await act(async () => vi.advanceTimersByTime(1_000));
    }
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe("replay health", () => {
  it("ignores resolved incidents when deriving service health", () => {
    const first = buildScenario("database");
    const second = buildScenario("payment");
    const events = [...first.events, ...second.events];
    const health = (incidents: Incident[]) => Object.fromEntries(replayServiceHealth(incidents, events).map((service) => [service.id, service.health]));
    expect(health([{ ...first.incident, status: "resolved" }, second.incident])).toMatchObject({ database: "healthy", payments: "degraded" });
  });
});
