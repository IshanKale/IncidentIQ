import type { Incident, Service, TelemetryEvent } from "@incidentiq/contracts";

const iso = (offsetSeconds: number) => new Date(Date.now() + offsetSeconds * 1000).toISOString();

export const demoServices = (): Service[] => [
  { id: "gateway", name: "API Gateway", health: "healthy", dependencies: ["orders"], lastSeen: iso(0) },
  { id: "orders", name: "Order Service", health: "healthy", dependencies: ["payments", "inventory", "database"], lastSeen: iso(0) },
  { id: "payments", name: "Payment Service", health: "healthy", dependencies: ["database"], lastSeen: iso(0) },
  { id: "inventory", name: "Inventory Service", health: "healthy", dependencies: ["database"], lastSeen: iso(0) },
  { id: "database", name: "PostgreSQL", health: "healthy", dependencies: [], lastSeen: iso(0) }
];

const scenarios = {
  database: [
    ["database", "critical", "Connection refused at postgres:5432", "dependency.error"],
    ["orders", "error", "Order persistence failed: upstream database unavailable", "request.error"],
    ["payments", "error", "Payment ledger write failed for trace", "request.error"],
    ["gateway", "warn", "POST /orders returned 503 after 184ms", "http.response"]
  ],
  payment: [
    ["payments", "error", "Provider timeout after 5000ms Authorization: Bearer demo-token-not-real", "dependency.timeout"],
    ["orders", "error", "Payment authorization exceeded order deadline", "request.error"],
    ["gateway", "warn", "POST /orders returned 504 after 5204ms", "http.response"]
  ],
  network: [
    ["inventory", "error", "getaddrinfo ENOTFOUND database.internal", "dependency.error"],
    ["payments", "info", "Payment ledger write committed in 9ms", "request.ok"],
    ["orders", "warn", "Inventory reservation unavailable; order held", "request.degraded"],
    ["gateway", "warn", "Order accepted with delayed inventory confirmation", "http.response"]
  ]
} as const;

export type DemoScenario = keyof typeof scenarios;

export function buildScenario(scenario: DemoScenario): { events: TelemetryEvent[]; incident: Incident; services: Service[] } {
  const traceId = `demo-${scenario}-${Date.now()}`;
  const events = scenarios[scenario].map(([service, severity, message, eventType], index): TelemetryEvent => ({
    id: `evt-${traceId}-${index + 1}`,
    timestamp: iso(index),
    service,
    severity,
    message,
    traceId,
    spanId: `span-${index + 1}`,
    eventType,
    metadata: { source: "synthetic-replay", scenario }
  }));
  const origin = scenario === "database" ? "database" : scenario === "payment" ? "payments" : "inventory";
  const title = scenario === "database" ? "Database connectivity failure" : scenario === "payment" ? "Payment provider latency" : "Inventory dependency resolution failure";
  const incident: Incident = {
    id: `inc-${traceId}`,
    title,
    severity: scenario === "database" ? "critical" : "error",
    status: "identified",
    createdAt: events[0]!.timestamp,
    affectedServices: [...new Set(events.filter((event) => event.severity !== "info").map((event) => event.service))],
    eventIds: events.map((event) => event.id),
    evidence: events.map((event, index) => ({ id: `ev-${index + 1}`, eventId: event.id, summary: event.message, deterministic: true })),
    hypotheses: [{
      id: `hyp-${scenario}-1`,
      description: `${origin} is the earliest failing dependency; downstream errors share trace ${traceId}.`,
      affectedService: origin,
      supportingEvidenceIds: ["ev-1", ...(events[1] ? ["ev-2"] : [])],
      contradictoryEvidenceIds: [],
      severity: scenario === "database" ? "critical" : "error",
      uncertainty: "low",
      verificationActions: [`Check ${origin} health endpoint`, "Compare first failure timestamps", "Verify downstream recovery"],
      alternatives: ["Transient network partition"],
      source: "deterministic"
    }],
    source: "hosted-replay"
  };
  const affected = new Set(incident.affectedServices);
  const services = demoServices().map((service) => ({ ...service, health: service.id === origin ? "down" as const : affected.has(service.id) ? "degraded" as const : service.health }));
  return { events, incident, services };
}

export const healthyEvents = (): TelemetryEvent[] => [
  { id: `evt-heartbeat-${Date.now()}`, timestamp: iso(0), service: "gateway", severity: "info", message: "Health check passed in 12ms", eventType: "health", metadata: { source: "synthetic-replay" } }
];
