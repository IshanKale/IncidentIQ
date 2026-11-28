import type { Incident, Service, Severity, TelemetryEvent } from "@incidentiq/contracts";

const iso = (offsetSeconds: number) => new Date(Date.now() + offsetSeconds * 1000).toISOString();

export const demoServices = (): Service[] => [
  { id: "gateway", name: "API Gateway", health: "healthy", dependencies: ["orders"], lastSeen: iso(0) },
  { id: "orders", name: "Order Service", health: "healthy", dependencies: ["payments", "inventory", "database"], lastSeen: iso(0) },
  { id: "payments", name: "Payment Service", health: "healthy", dependencies: ["database"], lastSeen: iso(0) },
  { id: "inventory", name: "Inventory Service", health: "healthy", dependencies: ["database"], lastSeen: iso(0) },
  { id: "database", name: "PostgreSQL", health: "healthy", dependencies: [], lastSeen: iso(0) }
];

type ScenarioEvent = readonly [service: string, severity: Severity, message: string, eventType: string];

// Each scenario is ordered telemetry only. The cause is not stored anywhere;
// the investigation has to work it out from these events.
const scenarios = {
  database: {
    title: "Order and payment writes failing",
    events: [
      ["database", "critical", "Connection refused at postgres:5432", "dependency.error"],
      ["orders", "error", "Order persistence failed: upstream database unavailable", "request.error"],
      ["payments", "error", "Payment ledger write failed: database connection refused", "request.error"],
      ["gateway", "warn", "POST /orders returned 503 after 184ms", "http.response"]
    ]
  },
  payment: {
    title: "Checkout requests timing out",
    events: [
      ["payments", "error", "Provider timeout after 5000ms Authorization: Bearer demo-token-not-real", "dependency.timeout"],
      ["inventory", "info", "Inventory reserved in 14ms", "request.ok"],
      ["orders", "error", "Payment authorization exceeded order deadline", "request.error"],
      ["gateway", "warn", "POST /orders returned 504 after 5204ms", "http.response"]
    ]
  },
  network: {
    title: "Inventory reservations failing",
    events: [
      ["inventory", "error", "getaddrinfo ENOTFOUND database.internal", "dependency.error"],
      ["payments", "info", "Payment ledger write committed in 9ms", "request.ok"],
      ["orders", "warn", "Inventory reservation unavailable; order held", "request.degraded"],
      ["gateway", "warn", "Order accepted with delayed inventory confirmation", "http.response"]
    ]
  }
} satisfies Record<string, { title: string; events: readonly ScenarioEvent[] }>;

export type DemoScenario = keyof typeof scenarios;

const SEVERITY_RANK: Record<Severity, number> = { debug: 0, info: 1, warn: 2, error: 3, critical: 4 };

export function buildScenario(scenario: DemoScenario): { events: TelemetryEvent[]; incident: Incident; services: Service[] } {
  const traceId = `demo-${scenario}-${Date.now()}`;
  const events = scenarios[scenario].events.map(([service, severity, message, eventType], index): TelemetryEvent => ({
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
  const worst = (items: readonly TelemetryEvent[]) =>
    items.reduce<Severity>((current, event) => (SEVERITY_RANK[event.severity] > SEVERITY_RANK[current] ? event.severity : current), "info");
  const failing = events.filter((event) => SEVERITY_RANK[event.severity] >= SEVERITY_RANK.warn);

  const incident: Incident = {
    id: `inc-${traceId}`,
    title: scenarios[scenario].title,
    severity: worst(events),
    status: "investigating",
    createdAt: events[0]?.timestamp ?? iso(0),
    affectedServices: [...new Set(failing.map((event) => event.service))],
    eventIds: events.map((event) => event.id),
    evidence: failing.map((event, index) => ({ id: `ev-${index + 1}`, eventId: event.id, summary: event.message, deterministic: true })),
    hypotheses: [],
    source: "hosted-replay"
  };

  // Health is what each service reported, not what the scenario is about.
  const services = demoServices().map((service) => {
    const own = events.filter((event) => event.service === service.id);
    if (!own.length) return service;
    const severity = worst(own);
    const health: Service["health"] = severity === "critical" ? "down" : SEVERITY_RANK[severity] >= SEVERITY_RANK.warn ? "degraded" : "healthy";
    return { ...service, health, lastSeen: own.at(-1)?.timestamp ?? service.lastSeen };
  });
  return { events, incident, services };
}

export const healthyEvents = (): TelemetryEvent[] => [
  {
    id: `evt-heartbeat-${Date.now()}`,
    timestamp: iso(0),
    service: "gateway",
    severity: "info",
    message: "Health check passed in 12ms",
    eventType: "health",
    metadata: { source: "synthetic-replay" }
  }
];
