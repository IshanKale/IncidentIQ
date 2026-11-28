import { useCallback, useState } from "react";
import type { Incident, Service, Severity, TelemetryEvent } from "@incidentiq/contracts";
import { demoServices, healthyEvents } from "../data/demo";
import { persistIncident, type StoredHistory } from "../storage/db";

const MAX_EVENTS = 2_000;
const MAX_INCIDENTS = 100;
const RANK: Record<Severity, number> = { debug: 0, info: 1, warn: 2, error: 3, critical: 4 };

/**
 * Service health for the hosted replay, derived from the telemetry of
 * incidents that are still open. Resolving one incident no longer marks every
 * service healthy while another incident is open.
 */
export function replayServiceHealth(incidents: readonly Incident[], events: readonly TelemetryEvent[]): Service[] {
  const open = new Set(incidents.filter((incident) => incident.status !== "resolved").flatMap((incident) => incident.eventIds));
  const worst = new Map<string, Severity>();
  for (const event of events) {
    if (!open.has(event.id)) continue;
    const current = worst.get(event.service);
    if (!current || RANK[event.severity] > RANK[current]) worst.set(event.service, event.severity);
  }
  return demoServices().map((service) => {
    const severity = worst.get(service.id);
    if (!severity) return service;
    const health: Service["health"] = severity === "critical" ? "down" : RANK[severity] >= RANK.warn ? "degraded" : "healthy";
    return { ...service, health };
  });
}

export interface ReplayScenario {
  events: TelemetryEvent[];
  incident: Incident;
  services: Service[];
}

export function useReplay() {
  const [events, setEvents] = useState<TelemetryEvent[]>(healthyEvents);
  const [services, setServices] = useState<Service[]>(demoServices);
  const [incidents, setIncidents] = useState<Incident[]>([]);

  const add = useCallback((scenario: ReplayScenario) => {
    setEvents((current) => [...current, ...scenario.events].slice(-MAX_EVENTS));
    setIncidents((current) => [...current, scenario.incident].slice(-MAX_INCIDENTS));
    setServices(scenario.services);
    void persistIncident(scenario.incident, scenario.events).catch(() => undefined);
  }, []);

  const resolve = useCallback(
    (id: string) => {
      const resolvedAt = new Date().toISOString();
      const next = incidents.map((incident) => (incident.id === id ? { ...incident, status: "resolved" as const, resolvedAt } : incident));
      const resolved = next.find((incident) => incident.id === id);
      setIncidents(next);
      setServices(replayServiceHealth(next, events));
      if (resolved) void persistIncident(resolved, []).catch(() => undefined);
    },
    [events, incidents]
  );

  const restore = useCallback((history: StoredHistory) => {
    if (!history.incidents.length) return;
    const restoredEvents = [...healthyEvents(), ...history.events];
    setIncidents(history.incidents);
    setEvents(restoredEvents);
    setServices(replayServiceHealth(history.incidents, restoredEvents));
  }, []);

  const clear = useCallback(() => {
    setEvents(healthyEvents());
    setIncidents([]);
    setServices(demoServices());
  }, []);

  return { events, services, incidents, add, resolve, restore, clear };
}
