import { createHash, randomUUID } from "node:crypto";
import type { Incident, Service, TelemetryEvent } from "@incidentiq/contracts";

const DEFAULT_DEPENDENCIES: Record<string, string[]> = {
  gateway: ["orders"],
  orders: ["payments", "inventory", "database"],
  payments: ["database"],
  inventory: ["database"],
  database: []
};

export class TelemetryStore {
  readonly events: TelemetryEvent[] = [];
  readonly incidents: Incident[] = [];
  readonly services = new Map<string, Service>();
  private readonly eventIds = new Set<string>();

  constructor(private readonly maxEvents = 2_000, private readonly maxIncidents = 100) {}

  add(input: Omit<TelemetryEvent, "id" | "traceId" | "spanId"> & { id?: string | undefined; traceId?: string | undefined; spanId?: string | undefined }): { event: TelemetryEvent; incident?: Incident } {
    const id = input.id || stableEventId(input);
    if (this.eventIds.has(id)) {
      const existing = this.events.find((event) => event.id === id);
      if (!existing) throw new Error("Event index is inconsistent");
      return { event: existing };
    }

    const { id: _inputId, traceId, spanId, ...required } = input;
    const event: TelemetryEvent = {
      ...required,
      id,
      ...(traceId === undefined ? {} : { traceId }),
      ...(spanId === undefined ? {} : { spanId })
    };
    this.events.push(event);
    this.eventIds.add(id);
    while (this.events.length > this.maxEvents) {
      const removed = this.events.shift();
      if (removed) this.eventIds.delete(removed.id);
    }

    const health = event.severity === "critical" ? "down" : event.severity === "error" || event.severity === "warn" ? "degraded" : "healthy";
    this.services.set(event.service, {
      id: event.service,
      name: event.service,
      health,
      dependencies: dependencyList(event),
      lastSeen: event.timestamp
    });

    const incident = isAnomaly(event) ? this.groupIncident(event) : undefined;
    return incident ? { event, incident } : { event };
  }

  snapshot() {
    return { events: [...this.events], services: [...this.services.values()], incidents: [...this.incidents] };
  }

  markRecovered(target: string): void {
    const service = this.services.get(target);
    if (service) this.services.set(target, { ...service, health: "healthy", lastSeen: new Date().toISOString() });
    for (const incident of this.incidents) {
      if (incident.status !== "resolved" && incident.affectedServices.includes(target)) {
        incident.status = "resolved";
        incident.resolvedAt = new Date().toISOString();
      }
    }
  }

  private groupIncident(event: TelemetryEvent): Incident {
    const eventTime = Date.parse(event.timestamp);
    const existing = [...this.incidents].reverse().find((incident) => {
      if (incident.status === "resolved") return false;
      if (event.traceId && incident.eventIds.some((id) => this.events.find((item) => item.id === id)?.traceId === event.traceId)) return true;
      return eventTime - Date.parse(incident.createdAt) < 120_000 && incident.affectedServices.some((service) => related(service, event.service));
    });

    if (existing) {
      if (!existing.eventIds.includes(event.id)) existing.eventIds.push(event.id);
      if (!existing.affectedServices.includes(event.service)) existing.affectedServices.push(event.service);
      existing.evidence.push({ id: `ev-${event.id}`, eventId: event.id, summary: event.message.slice(0, 240), deterministic: true });
      if (severityRank(event.severity) > severityRank(existing.severity)) existing.severity = event.severity;
      return existing;
    }

    const incident: Incident = {
      id: `inc-${randomUUID()}`,
      title: `${event.service} ${event.eventType.replaceAll("_", " ")}`,
      severity: event.severity,
      status: "investigating",
      createdAt: event.timestamp,
      affectedServices: [event.service],
      eventIds: [event.id],
      evidence: [{ id: `ev-${event.id}`, eventId: event.id, summary: event.message.slice(0, 240), deterministic: true }],
      hypotheses: [],
      source: "connected"
    };
    this.incidents.push(incident);
    while (this.incidents.length > this.maxIncidents) this.incidents.shift();
    return incident;
  }
}

function stableEventId(input: Omit<TelemetryEvent, "id" | "traceId" | "spanId"> & { traceId?: string | undefined; spanId?: string | undefined }): string {
  const digest = createHash("sha256")
    .update([input.timestamp, input.service, input.severity, input.eventType, input.message, input.traceId ?? "", input.spanId ?? ""].join("\0"))
    .digest("hex")
    .slice(0, 24);
  return `evt-${digest}`;
}

function dependencyList(event: TelemetryEvent): string[] {
  const supplied = event.metadata.dependencies;
  if (Array.isArray(supplied) && supplied.every((value) => typeof value === "string")) return [...new Set(supplied)];
  return DEFAULT_DEPENDENCIES[event.service] ?? [];
}

function isAnomaly(event: TelemetryEvent): boolean {
  return event.severity === "error" || event.severity === "critical" || event.eventType === "dependency_timeout";
}

function related(left: string, right: string): boolean {
  return left === right || (DEFAULT_DEPENDENCIES[left]?.includes(right) ?? false) || (DEFAULT_DEPENDENCIES[right]?.includes(left) ?? false);
}

function severityRank(severity: TelemetryEvent["severity"]): number {
  return ["debug", "info", "warn", "error", "critical"].indexOf(severity);
}
