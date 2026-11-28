import { useCallback, useEffect, useRef, useState } from "react";
import type { Hypothesis, Incident, InferenceMetric, TelemetryEvent } from "@incidentiq/contracts";
import type { DeterministicPrivacyFirewall } from "@incidentiq/privacy";
import type { InvestigationOrchestrator } from "../agents/orchestrator";
import type { InvestigationResult } from "../inference/types";
import { persistInvestigation } from "../storage/db";
import type { AppSettings } from "../types";

const MAX_METRICS = 500;
const MAX_CONTEXT_EVENTS = 200;
/** Wait for an incident to stop growing before investigating it. */
export const SETTLE_MS = 2_500;
/** Investigate anyway after this long, because steady traffic can keep an incident growing indefinitely. */
export const MAX_WAIT_MS = 6_000;
/** A connected incident is investigated at most this many times as it grows. */
const MAX_RUNS_PER_INCIDENT = 2;

export type PrivacyPreview = ReturnType<DeterministicPrivacyFirewall["preview"]>;

/**
 * The events an investigation sees: the incident's own events plus every
 * event on the same traces. Successful sibling calls on a shared trace are
 * what let the analysis tell a dead dependency from one unreachable caller.
 */
export function investigationEvents(incident: Incident, events: readonly TelemetryEvent[]): TelemetryEvent[] {
  const ids = new Set(incident.eventIds);
  const traces = new Set(events.filter((event) => ids.has(event.id) && event.traceId).map((event) => event.traceId));
  return events.filter((event) => ids.has(event.id) || (event.traceId !== undefined && traces.has(event.traceId))).slice(-MAX_CONTEXT_EVENTS);
}

/** Hypotheses from an investigation replace the incident's own, when it produced any. */
export function withHypotheses(incidents: readonly Incident[], results: ReadonlyMap<string, InvestigationResult>): Incident[] {
  return incidents.map((incident) => {
    const hypotheses: Hypothesis[] = results.get(incident.id)?.stages.flatMap((stage) => stage.hypotheses) ?? [];
    return hypotheses.length ? { ...incident, hypotheses } : incident;
  });
}

export function useInvestigations(orchestrator: InvestigationOrchestrator, firewall: DeterministicPrivacyFirewall, settings: AppSettings) {
  const [results, setResults] = useState<ReadonlyMap<string, InvestigationResult>>(new Map());
  const [running, setRunning] = useState<ReadonlySet<string>>(new Set());
  const [latestId, setLatestId] = useState<string>();
  const [metrics, setMetrics] = useState<InferenceMetric[]>([]);
  const [preview, setPreview] = useState<PrivacyPreview>();
  // Mode and consent are read when a run starts, not captured when it was scheduled.
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const run = useCallback(
    async (incident: Incident, events: TelemetryEvent[]) => {
      setLatestId(incident.id);
      setRunning((current) => new Set(current).add(incident.id));
      setPreview(firewall.preview(events.map((event) => event.message).join("\n")));
      const { inferenceMode, cloudConsent } = settingsRef.current;
      try {
        const result = await orchestrator.investigate({ incident, events, mode: inferenceMode, cloudConsent });
        setResults((current) => new Map(current).set(incident.id, result));
        setMetrics((current) => [...current, ...result.metrics].slice(-MAX_METRICS));
        void persistInvestigation(result).catch(() => undefined);
      } finally {
        setRunning((current) => {
          const next = new Set(current);
          next.delete(incident.id);
          return next;
        });
      }
    },
    [firewall, orchestrator]
  );

  const restore = useCallback((saved: readonly InvestigationResult[], savedMetrics: readonly InferenceMetric[]) => {
    if (!saved.length && !savedMetrics.length) return;
    setResults((current) => new Map([...saved.map((result) => [result.incidentId, result] as const), ...current]));
    setMetrics((current) => [...savedMetrics, ...current].slice(-MAX_METRICS));
  }, []);

  const clear = useCallback(() => {
    setResults(new Map());
    setMetrics([]);
    setPreview(undefined);
    setLatestId(undefined);
  }, []);

  return {
    results,
    metrics,
    preview,
    investigation: latestId ? results.get(latestId) : undefined,
    investigating: latestId ? running.has(latestId) : false,
    run,
    restore,
    clear
  };
}

/**
 * Investigates connected incidents once they settle, instead of on the first
 * event, and no later than MAX_WAIT_MS after a run becomes due. An incident
 * that grows by half again is investigated once more, with every run bounded
 * by the orchestrator's request limit.
 */
export function useAutoInvestigation(
  enabled: boolean,
  incidents: readonly Incident[],
  events: readonly TelemetryEvent[],
  run: (incident: Incident, events: TelemetryEvent[]) => Promise<void>
): void {
  const latest = useRef({ incidents, events });
  useEffect(() => {
    latest.current = { incidents, events };
  }, [incidents, events]);
  const tracked = useRef(
    new Map<string, { size: number; runs: number; lastRunSize: number; dueBy?: number | undefined; timer?: ReturnType<typeof setTimeout> }>()
  );

  useEffect(() => {
    if (!enabled) return;
    for (const incident of incidents) {
      if (incident.status === "resolved") continue;
      const entry = tracked.current.get(incident.id) ?? { size: 0, runs: 0, lastRunSize: 0 };
      tracked.current.set(incident.id, entry);
      if (entry.size === incident.eventIds.length || entry.runs >= MAX_RUNS_PER_INCIDENT) continue;
      entry.size = incident.eventIds.length;
      clearTimeout(entry.timer);
      const now = Date.now();
      entry.dueBy ??= now + MAX_WAIT_MS;
      entry.timer = setTimeout(() => {
        const current = latest.current.incidents.find((item) => item.id === incident.id);
        if (!current || current.status === "resolved") return;
        if (entry.runs > 0 && current.eventIds.length < entry.lastRunSize * 1.5) return;
        entry.dueBy = undefined;
        entry.runs += 1;
        entry.lastRunSize = current.eventIds.length;
        void run(current, investigationEvents(current, latest.current.events));
      }, Math.max(0, Math.min(SETTLE_MS, entry.dueBy - now)));
    }
  }, [enabled, incidents, run]);

  useEffect(() => {
    if (enabled) return;
    for (const entry of tracked.current.values()) clearTimeout(entry.timer);
    tracked.current.clear();
  }, [enabled]);

  useEffect(() => {
    const entries = tracked.current;
    return () => {
      for (const entry of entries.values()) clearTimeout(entry.timer);
    };
  }, []);
}
