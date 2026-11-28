import type { Hypothesis, RecoveryAction, Severity, TelemetryEvent } from "@incidentiq/contracts";
import { isRecoveryAllowed } from "@incidentiq/telemetry";

/** Service name to the services it calls. */
export type Topology = Readonly<Record<string, readonly string[]>>;

export const DEMO_TOPOLOGY: Topology = {
  gateway: ["orders"],
  orders: ["payments", "inventory", "database"],
  payments: ["database"],
  inventory: ["database"],
  database: []
};

export interface Suspect {
  service: string;
  /** Higher is more likely to be the origin. Only meaningful relative to other suspects. */
  score: number;
  /** `origin` has no credible failing dependency; `symptom` fails because something below it does. */
  role: "origin" | "symptom";
  failureCount: number;
  firstFailureAt: string | undefined;
  /** Services whose failure messages name this service. */
  blamedBy: string[];
  /** Dependents that succeeded against this service after it was first blamed. */
  reachableFrom: string[];
  /** Failing services that call this one directly or indirectly. */
  downstream: string[];
  evidenceEventIds: string[];
  contradictingEventIds: string[];
  reasons: string[];
}

export interface FailurePattern {
  eventType: string;
  count: number;
  services: string[];
  firstEventId: string;
}

export interface RecoveryProposal {
  type: RecoveryAction["type"];
  target: string;
  reason: string;
}

export interface RootCauseAnalysis {
  suspects: Suspect[];
  hypotheses: Hypothesis[];
  patterns: FailurePattern[];
  failureEventIds: string[];
  recovery: RecoveryProposal | undefined;
}

const SEVERITY_RANK: Record<Severity, number> = { debug: 0, info: 1, warn: 2, error: 3, critical: 4 };
const FAILURE_WORDS = /\b(?:timeout|timed out|exceeded|deadline|refused|unreachable|unavailable|failed|failure|error|denied|rejected|invalid|enotfound|econnrefused|econnreset|delayed|5\d\d)\b/iu;
const LATENCY_WORDS = /\b(?:latency|timeout|timed out|exceeded|deadline|slow)\b/iu;
const CONFIG_WORDS = /\b(?:config(?:uration)?|api[_ ]?key|credential|misconfigur\w*)\b/iu;
const RESOLUTION_WORDS = /\b(?:enotfound|getaddrinfo|dns)\b/iu;
const ALIASES: Readonly<Record<string, RegExp>> = {
  database: /\b(?:database|postgres(?:ql)?|db)\b|:5432\b/iu
};

/**
 * Ranks the probable origin of an incident from telemetry alone. The analysis
 * is deterministic so it can run offline and act as the reference the AI
 * stages confirm or challenge.
 *
 * Signals, in order of weight: other services naming a dependency in their
 * failures, the number of failing services above it in the call graph, own
 * critical failures, and being first to fail. Successful calls from a
 * dependent after the first failure count against a suspect, which separates
 * "the database is down" from "inventory cannot reach a healthy database".
 */
export function analyzeRootCause(events: readonly TelemetryEvent[], topology: Topology = DEMO_TOPOLOGY): RootCauseAnalysis {
  const graph = mergeTopology(topology, events);
  const ordered = [...events].sort((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp));
  const failures = ordered.filter(isFailureSignal);
  const failing = new Set(failures.map((event) => event.service));
  const blame = collectBlame(failures, graph);

  const candidates = new Set([...failing, ...blame.keys()]);
  const earliest = failures[0]?.timestamp;
  const suspects = [...candidates].map((service) => {
    const own = failures.filter((event) => event.service === service);
    const blamers = blame.get(service) ?? [];
    const firstBlameAt = Math.min(...own.map(time), ...blamers.map(({ event }) => time(event)), Number.POSITIVE_INFINITY);
    const contradicting = ordered.filter(
      (event) =>
        !isFailureSignal(event) &&
        event.service !== service &&
        (graph.get(event.service) ?? []).includes(service) &&
        time(event) >= firstBlameAt &&
        !failing.has(event.service)
    );
    const downstream = [...failing].filter((other) => other !== service && dependsOn(graph, other, service));
    const blamedBy = unique(blamers.map(({ event }) => event.service));
    const reachableFrom = unique(contradicting.map((event) => event.service));
    const critical = own.some((event) => event.severity === "critical");

    let score = 3 * blamedBy.length + 2 * downstream.length + (critical ? 2 : 0) + (own[0] && own[0].timestamp === earliest ? 1 : 0);
    if (own.length === 0 && reachableFrom.length) score *= 0.4;

    return {
      service,
      score,
      role: "origin" as Suspect["role"],
      failureCount: own.length,
      firstFailureAt: own[0]?.timestamp,
      blamedBy,
      reachableFrom,
      downstream,
      evidenceEventIds: unique([...own, ...blamers.map(({ event }) => event)].map((event) => event.id)).slice(0, 12),
      contradictingEventIds: contradicting.map((event) => event.id).slice(0, 6),
      reasons: [] as string[]
    };
  });

  // A suspect is only a symptom when something it depends on is a credible
  // failure: failing itself, or blamed without being contradicted.
  const credible = new Set(suspects.filter((suspect) => suspect.failureCount > 0 || suspect.reachableFrom.length === 0).map((suspect) => suspect.service));
  for (const suspect of suspects) {
    const failingBelow = [...credible].filter((other) => other !== suspect.service && dependsOn(graph, suspect.service, other));
    if (failingBelow.length) {
      suspect.role = "symptom";
      suspect.score = round(suspect.score * 0.3);
    } else {
      suspect.score = round(suspect.score);
    }
    suspect.reasons = explain(suspect, failingBelow, failures);
  }

  suspects.sort((left, right) => right.score - left.score || compareTime(left.firstFailureAt, right.firstFailureAt) || left.service.localeCompare(right.service));
  const recovery = proposeRecovery(suspects[0], failures);
  return {
    suspects,
    hypotheses: toHypotheses(suspects, failures),
    patterns: summarizePatterns(failures),
    failureEventIds: failures.map((event) => event.id),
    recovery
  };
}

/** Maps the leading suspect to the one allowlisted sandbox action that addresses it, if any. */
export function proposeRecovery(origin: Suspect | undefined, failures: readonly TelemetryEvent[]): RecoveryProposal | undefined {
  if (!origin || origin.role !== "origin") return undefined;
  const text = failures.filter((event) => event.service === origin.service).map((event) => `${event.eventType} ${event.message}`).join("\n");
  const candidates: RecoveryProposal[] = [];
  if (origin.service === "payments" && CONFIG_WORDS.test(text)) {
    candidates.push({ type: "clear-config-failure", target: "payments", reason: "Payments reports a configuration failure." });
  }
  if (origin.service === "payments" && LATENCY_WORDS.test(text)) {
    candidates.push({ type: "reset-latency", target: "payments", reason: "Payments exceeds its latency budget." });
  }
  if (origin.failureCount === 0 || origin.blamedBy.length > 0) {
    candidates.push({ type: "restore-dependency", target: origin.service, reason: `Dependents report ${origin.service} as unreachable.` });
  }
  candidates.push({ type: "restore-service", target: origin.service, reason: `${origin.service} is the earliest failing service.` });
  return candidates.find((candidate) => isRecoveryAllowed({ ...candidate, approved: true }));
}

function collectBlame(failures: readonly TelemetryEvent[], graph: Map<string, string[]>) {
  const blame = new Map<string, { event: TelemetryEvent }[]>();
  const nodes = [...graph.keys()];
  for (const event of failures) {
    for (const node of nodes) {
      if (node === event.service || !dependsOn(graph, event.service, node)) continue;
      if (!mentions(event.message, node)) continue;
      const list = blame.get(node) ?? [];
      list.push({ event });
      blame.set(node, list);
    }
  }
  return blame;
}

function mentions(message: string, service: string): boolean {
  const alias = ALIASES[service];
  if (alias?.test(message)) return true;
  const singular = service.endsWith("s") ? service.slice(0, -1) : service;
  return new RegExp(`\\b(?:${escape(service)}|${escape(singular)})\\b`, "iu").test(message);
}

function explain(suspect: Suspect, failingBelow: string[], failures: readonly TelemetryEvent[]): string[] {
  const reasons: string[] = [];
  if (suspect.failureCount === 0 && suspect.reachableFrom.length) {
    reasons.push(`${capitalize(list(suspect.reachableFrom))} reached it successfully after the first failure.`);
  }
  if (suspect.role === "symptom") reasons.push(`Depends on failing ${list(failingBelow)}.`);
  if (suspect.blamedBy.length) reasons.push(`${capitalize(list(suspect.blamedBy))} report${suspect.blamedBy.length === 1 ? "s" : ""} failures reaching it.`);
  if (suspect.failureCount === 0) reasons.push("Reports no telemetry of its own; its state is inferred from dependents.");
  if (suspect.downstream.length) reasons.push(`${suspect.downstream.length} failing service${suspect.downstream.length === 1 ? "" : "s"} call${suspect.downstream.length === 1 ? "s" : ""} it: ${list(suspect.downstream)}.`);
  if (suspect.failureCount > 0 && suspect.reachableFrom.length) {
    reasons.push(`${capitalize(list(suspect.reachableFrom))} reached it successfully after the first failure.`);
  }
  if (suspect.firstFailureAt && suspect.firstFailureAt === failures[0]?.timestamp) reasons.push("Failed first.");
  const own = failures.filter((event) => event.service === suspect.service).map((event) => event.message).join("\n");
  if (RESOLUTION_WORDS.test(own)) reasons.push("Its own errors are name-resolution failures, which point at its configuration or DNS.");
  return reasons;
}

function toHypotheses(suspects: readonly Suspect[], failures: readonly TelemetryEvent[]): Hypothesis[] {
  const [top, runnerUp] = suspects;
  if (!top || top.score <= 0) return [];
  const severity = failures.reduce<Severity>((worst, event) => (SEVERITY_RANK[event.severity] > SEVERITY_RANK[worst] ? event.severity : worst), "warn");
  const ranked = suspects.filter((suspect) => suspect.score > 0).slice(0, 3);

  return ranked.map((suspect, index) => {
    const independentSignals = Number(suspect.blamedBy.length > 0) + Number(suspect.downstream.length > 0) + Number(suspect.failureCount > 0);
    const margin = index === 0 ? suspect.score - (runnerUp?.score ?? 0) : 0;
    const uncertainty: Hypothesis["uncertainty"] =
      index > 0 || suspect.role === "symptom" ? "high" : margin >= suspect.score / 2 && independentSignals >= 2 ? "low" : "medium";
    return {
      id: `rca-${suspect.service}`,
      description: describe(suspect),
      affectedService: suspect.service,
      supportingEvidenceIds: suspect.evidenceEventIds,
      contradictoryEvidenceIds: suspect.contradictingEventIds,
      severity,
      uncertainty,
      verificationActions: verificationFor(suspect),
      alternatives: ranked.filter((other) => other !== suspect).map((other) => `${other.service}: ${other.reasons[0] ?? "also failing"}`),
      source: "deterministic"
    };
  });
}

function describe(suspect: Suspect): string {
  const lead = suspect.role === "origin" ? `${suspect.service} is the probable origin.` : `${suspect.service} is failing, likely as a symptom.`;
  return [lead, ...suspect.reasons.filter((reason) => !reason.startsWith("Depends on") || suspect.role === "symptom")].join(" ");
}

function verificationFor(suspect: Suspect): string[] {
  const actions = [`Check the ${suspect.service} health endpoint and its recent error rate.`];
  if (suspect.failureCount === 0) actions.push(`Connect to ${suspect.service} directly from a host that is not failing.`);
  if (suspect.reachableFrom.length) actions.push(`Compare network and configuration between ${suspect.blamedBy.join(", ") || "the failing callers"} and ${suspect.reachableFrom.join(", ")}.`);
  if (suspect.downstream.length) actions.push(`Confirm ${suspect.downstream.join(", ")} recover once ${suspect.service} is healthy.`);
  return actions;
}

function summarizePatterns(failures: readonly TelemetryEvent[]): FailurePattern[] {
  const patterns = new Map<string, FailurePattern>();
  for (const event of failures) {
    const pattern = patterns.get(event.eventType) ?? { eventType: event.eventType, count: 0, services: [], firstEventId: event.id };
    pattern.count += 1;
    if (!pattern.services.includes(event.service)) pattern.services.push(event.service);
    patterns.set(event.eventType, pattern);
  }
  return [...patterns.values()].sort((left, right) => right.count - left.count);
}

function isFailureSignal(event: TelemetryEvent): boolean {
  if (SEVERITY_RANK[event.severity] >= SEVERITY_RANK.error) return true;
  return event.severity === "warn" && FAILURE_WORDS.test(`${event.eventType.replace(/[._-]/gu, " ")} ${event.message}`);
}

function mergeTopology(topology: Topology, events: readonly TelemetryEvent[]): Map<string, string[]> {
  const graph = new Map<string, string[]>(Object.entries(topology).map(([service, dependencies]) => [service, [...dependencies]]));
  for (const event of events) {
    const declared = event.metadata.dependencies;
    if (Array.isArray(declared) && declared.every((value): value is string => typeof value === "string")) {
      graph.set(event.service, unique([...(graph.get(event.service) ?? []), ...declared]));
    } else if (!graph.has(event.service)) {
      graph.set(event.service, []);
    }
    for (const dependency of graph.get(event.service) ?? []) if (!graph.has(dependency)) graph.set(dependency, []);
  }
  return graph;
}

function dependsOn(graph: Map<string, string[]>, service: string, target: string, seen = new Set<string>()): boolean {
  if (seen.has(service)) return false;
  seen.add(service);
  return (graph.get(service) ?? []).some((dependency) => dependency === target || dependsOn(graph, dependency, target, seen));
}

const time = (event: TelemetryEvent) => Date.parse(event.timestamp);
const unique = <T>(values: readonly T[]) => [...new Set(values)];
const round = (value: number) => Math.round(value * 10) / 10;
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const list = (values: readonly string[]) =>
  values.length <= 1 ? (values[0] ?? "") : `${values.slice(0, -1).join(", ")} and ${values.at(-1)}`;

function compareTime(left: string | undefined, right: string | undefined): number {
  if (left === right) return 0;
  if (left === undefined) return 1;
  if (right === undefined) return -1;
  return Date.parse(left) - Date.parse(right);
}
