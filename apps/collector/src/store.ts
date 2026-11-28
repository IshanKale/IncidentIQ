import { createHash, randomUUID } from "node:crypto";
import type { CollectorSnapshot, Incident, Service, Severity, TelemetryEvent } from "@incidentiq/contracts";

/** Topology used when an event does not declare `metadata.dependencies`. */
export const DEFAULT_DEPENDENCIES: Readonly<Record<string, readonly string[]>> = {
  gateway: ["orders"],
  orders: ["payments", "inventory", "database"],
  payments: ["database"],
  inventory: ["database"],
  database: []
};

/** Health reflects the worst severity a service reported in this window. */
export const HEALTH_WINDOW_MS = 60_000;
/** A failure joins an open incident when it arrives within this gap of the incident's last failure. */
export const GROUPING_GAP_MS = 120_000;

const MAX_INCIDENT_EVENTS = 500;
const MAX_INCIDENT_EVIDENCE = 50;
const MAX_TRACE_INDEX = 10_000;
const MAX_RECENT_PER_SERVICE = 200;
const SEVERITY_RANK: Record<Severity, number> = { debug: 0, info: 1, warn: 2, error: 3, critical: 4 };

export type TelemetryInput = Omit<TelemetryEvent, "id" | "traceId" | "spanId"> & {
  id?: string | undefined;
  traceId?: string | undefined;
  spanId?: string | undefined;
};

export interface AddResult {
  event: TelemetryEvent;
  duplicate: boolean;
  incident?: Incident;
  /** The reporting service plus any dependency nodes this event introduced. */
  services: Service[];
}

export interface StoreOptions {
  maxEvents?: number;
  maxIncidents?: number;
}

interface ServiceState {
  id: string;
  dependencies: string[];
  lastSeen: string;
  /** False for dependencies that other services reference but that never reported telemetry. */
  observed: boolean;
  recent: { at: number; rank: number }[];
  recoveredAt: number;
}

interface IncidentState {
  incident: Incident;
  lastFailureAt: number;
  titleRank: number;
}

export class TelemetryStore {
  private readonly events: TelemetryEvent[] = [];
  private readonly eventsById = new Map<string, TelemetryEvent>();
  private readonly services = new Map<string, ServiceState>();
  private readonly incidents: IncidentState[] = [];
  private readonly traceToIncident = new Map<string, string>();
  private readonly maxEvents: number;
  private readonly maxIncidents: number;

  constructor(options: StoreOptions = {}) {
    this.maxEvents = options.maxEvents ?? 2_000;
    this.maxIncidents = options.maxIncidents ?? 100;
  }

  get eventCount(): number {
    return this.events.length;
  }

  add(input: TelemetryInput, now = Date.now()): AddResult {
    const id = input.id || stableEventId(input);
    const existing = this.eventsById.get(id);
    if (existing) return { event: existing, duplicate: true, services: [] };

    const { id: _ignored, traceId, spanId, ...required } = input;
    const event: TelemetryEvent = {
      ...required,
      id,
      service: required.service.trim().toLowerCase(),
      ...(traceId ? { traceId } : {}),
      ...(spanId ? { spanId } : {})
    };
    this.appendEvent(event);

    const services = this.recordServiceEvent(event, now);
    const incident = isAnomaly(event) ? this.groupIncident(event) : undefined;
    return incident ? { event, duplicate: false, incident, services } : { event, duplicate: false, services };
  }

  snapshot(now = Date.now()): CollectorSnapshot {
    return {
      events: [...this.events],
      services: [...this.services.values()].map((state) => toService(state, now)),
      incidents: this.incidents.map(({ incident }) => structuredClone(incident))
    };
  }

  getIncident(id: string): Incident | undefined {
    const state = this.incidents.find(({ incident }) => incident.id === id);
    return state ? structuredClone(state.incident) : undefined;
  }

  markRecovering(incidentId: string): Incident | undefined {
    const state = this.incidents.find(({ incident }) => incident.id === incidentId);
    if (!state || state.incident.status === "resolved") return undefined;
    state.incident.status = "recovering";
    return structuredClone(state.incident);
  }

  /**
   * Resolves one incident after an approved recovery. Health windows for the
   * recovered target and every affected service restart, so old failures do not
   * keep a recovered service marked degraded.
   */
  resolveIncident(incidentId: string, target: string, now = Date.now()): { incident: Incident; services: Service[] } | undefined {
    const state = this.incidents.find(({ incident }) => incident.id === incidentId);
    if (!state) return undefined;
    state.incident.status = "resolved";
    state.incident.resolvedAt = new Date(now).toISOString();

    const touched = new Set([target, ...state.incident.affectedServices]);
    const services: Service[] = [];
    for (const name of touched) {
      const service = this.services.get(name);
      if (!service) continue;
      service.recoveredAt = now;
      services.push(toService(service, now));
    }
    return { incident: structuredClone(state.incident), services };
  }

  private appendEvent(event: TelemetryEvent): void {
    this.events.push(event);
    this.eventsById.set(event.id, event);
    while (this.events.length > this.maxEvents) {
      const removed = this.events.shift();
      if (removed) this.eventsById.delete(removed.id);
    }
  }

  private recordServiceEvent(event: TelemetryEvent, now: number): Service[] {
    const state = this.ensureService(event.service, event.timestamp);
    state.observed = true;
    state.lastSeen = event.timestamp;
    state.dependencies = dependencyList(event);
    state.recent.push({ at: now, rank: SEVERITY_RANK[event.severity] });
    const cutoff = now - HEALTH_WINDOW_MS;
    while (state.recent.length > MAX_RECENT_PER_SERVICE || (state.recent[0] && state.recent[0].at < cutoff)) {
      state.recent.shift();
    }

    const changed = [toService(state, now)];
    for (const dependency of state.dependencies) {
      if (this.services.has(dependency)) continue;
      changed.push(toService(this.ensureService(dependency, event.timestamp), now));
    }
    return changed;
  }

  private ensureService(id: string, seenAt: string): ServiceState {
    let state = this.services.get(id);
    if (!state) {
      state = {
        id,
        dependencies: [...(DEFAULT_DEPENDENCIES[id] ?? [])],
        lastSeen: seenAt,
        observed: false,
        recent: [],
        recoveredAt: 0
      };
      this.services.set(id, state);
    }
    return state;
  }

  private groupIncident(event: TelemetryEvent): Incident {
    const at = Date.parse(event.timestamp);
    const rank = SEVERITY_RANK[event.severity];
    const state = this.findOpenIncident(event, at);

    if (state) {
      const { incident } = state;
      if (incident.eventIds.length < MAX_INCIDENT_EVENTS) incident.eventIds.push(event.id);
      if (incident.evidence.length < MAX_INCIDENT_EVIDENCE) incident.evidence.push(evidenceFor(event));
      if (!incident.affectedServices.includes(event.service)) incident.affectedServices.push(event.service);
      if (rank > SEVERITY_RANK[incident.severity]) incident.severity = event.severity;
      if (rank > state.titleRank) {
        incident.title = titleFor(event);
        state.titleRank = rank;
      }
      state.lastFailureAt = Math.max(state.lastFailureAt, at);
      this.indexTrace(event, incident.id);
      return structuredClone(incident);
    }

    const incident: Incident = {
      id: `inc-${randomUUID()}`,
      title: titleFor(event),
      severity: event.severity,
      status: "investigating",
      createdAt: event.timestamp,
      affectedServices: [event.service],
      eventIds: [event.id],
      evidence: [evidenceFor(event)],
      hypotheses: [],
      source: "connected"
    };
    this.incidents.push({ incident, lastFailureAt: at, titleRank: rank });
    this.indexTrace(event, incident.id);
    while (this.incidents.length > this.maxIncidents) {
      const removed = this.incidents.shift();
      if (removed) this.forgetTraces(removed.incident.id);
    }
    return structuredClone(incident);
  }

  private findOpenIncident(event: TelemetryEvent, at: number): IncidentState | undefined {
    if (event.traceId) {
      const incidentId = this.traceToIncident.get(event.traceId);
      const byTrace = this.incidents.find(({ incident }) => incident.id === incidentId);
      if (byTrace && byTrace.incident.status !== "resolved") return byTrace;
    }
    for (let index = this.incidents.length - 1; index >= 0; index -= 1) {
      const state = this.incidents[index];
      if (!state || state.incident.status === "resolved") continue;
      if (Math.abs(at - state.lastFailureAt) > GROUPING_GAP_MS) continue;
      if (state.incident.affectedServices.some((service) => this.related(service, event.service))) return state;
    }
    return undefined;
  }

  private related(left: string, right: string): boolean {
    if (left === right) return true;
    const dependenciesOf = (name: string) => this.services.get(name)?.dependencies ?? DEFAULT_DEPENDENCIES[name] ?? [];
    return dependenciesOf(left).includes(right) || dependenciesOf(right).includes(left);
  }

  private indexTrace(event: TelemetryEvent, incidentId: string): void {
    if (!event.traceId) return;
    this.traceToIncident.delete(event.traceId);
    this.traceToIncident.set(event.traceId, incidentId);
    while (this.traceToIncident.size > MAX_TRACE_INDEX) {
      const oldest = this.traceToIncident.keys().next().value;
      if (oldest === undefined) break;
      this.traceToIncident.delete(oldest);
    }
  }

  private forgetTraces(incidentId: string): void {
    for (const [trace, id] of this.traceToIncident) {
      if (id === incidentId) this.traceToIncident.delete(trace);
    }
  }
}

function toService(state: ServiceState, now: number): Service {
  return {
    id: state.id,
    name: state.id,
    health: healthOf(state, now),
    dependencies: [...state.dependencies],
    lastSeen: state.lastSeen
  };
}

function healthOf(state: ServiceState, now: number): Service["health"] {
  if (!state.observed) return "unknown";
  const since = Math.max(now - HEALTH_WINDOW_MS, state.recoveredAt);
  let worst = SEVERITY_RANK.info;
  for (const sample of state.recent) {
    if (sample.at >= since) worst = Math.max(worst, sample.rank);
  }
  if (worst >= SEVERITY_RANK.critical) return "down";
  if (worst >= SEVERITY_RANK.warn) return "degraded";
  return "healthy";
}

function evidenceFor(event: TelemetryEvent): Incident["evidence"][number] {
  return { id: `ev-${event.id}`, eventId: event.id, summary: event.message.slice(0, 240), deterministic: true };
}

function titleFor(event: TelemetryEvent): string {
  const words = event.eventType.replace(/[._-]+/gu, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : `${event.service} failure`;
}

function stableEventId(input: TelemetryInput): string {
  const digest = createHash("sha256")
    .update([input.timestamp, input.service, input.severity, input.eventType, input.message, input.traceId ?? "", input.spanId ?? ""].join("\0"))
    .digest("hex")
    .slice(0, 24);
  return `evt-${digest}`;
}

function dependencyList(event: TelemetryEvent): string[] {
  const supplied = event.metadata.dependencies;
  if (Array.isArray(supplied) && supplied.every((value): value is string => typeof value === "string")) {
    return [...new Set(supplied.map((value) => value.trim().toLowerCase()).filter(Boolean))];
  }
  return [...(DEFAULT_DEPENDENCIES[event.service] ?? [])];
}

function isAnomaly(event: TelemetryEvent): boolean {
  return SEVERITY_RANK[event.severity] >= SEVERITY_RANK.error || event.eventType === "dependency_timeout";
}
