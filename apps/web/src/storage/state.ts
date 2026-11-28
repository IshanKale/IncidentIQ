import type { Incident, InferenceMetric } from "@incidentiq/contracts";
import type { InvestigationResult } from "../inference/types";
import type { AppSettings } from "../types";

const retryableErrors = new Set(["NETWORK_UNAVAILABLE", "REQUEST_TIMEOUT", "CLOUD_CONSENT_REQUIRED"]);

export function mergeCollectorIncidents(local: Incident[], remote: Incident[]): Incident[] {
  const localById = new Map(local.map((incident) => [incident.id, incident]));
  const merged = remote.map((incident) => {
    const existing = localById.get(incident.id);
    if (!existing) return incident;
    localById.delete(incident.id);
    const locallyResolved = existing.status === "resolved";
    return {
      ...incident,
      hypotheses: existing.hypotheses.length ? existing.hypotheses : incident.hypotheses,
      status: locallyResolved ? existing.status : incident.status,
      ...(locallyResolved && existing.resolvedAt ? { resolvedAt: existing.resolvedAt } : {})
    };
  });
  return [...localById.values(), ...merged]
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .slice(-100);
}

export function mergeMetrics(current: InferenceMetric[], incoming: InferenceMetric[]): InferenceMetric[] {
  const byId = new Map(current.map((metric) => [metric.id, metric]));
  for (const metric of incoming) byId.set(metric.id, metric);
  return [...byId.values()].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)).slice(-500);
}

export function applyInvestigationResult(incident: Incident, outcome: InvestigationResult): Incident {
  const hypotheses = outcome.stages.flatMap((stage) => stage.hypotheses);
  if (!hypotheses.length) return incident;
  return {
    ...incident,
    hypotheses,
    status: incident.status === "investigating" ? "identified" : incident.status
  };
}

export function shouldQueueInvestigation(outcome: InvestigationResult, settings: AppSettings): boolean {
  if (settings.outageSurvivalMode) return true;
  if (outcome.metrics.some((metric) => metric.errorCode === "QUOTA_EXHAUSTED")) return false;
  return outcome.metrics.some((metric) => !metric.success && metric.errorCode && retryableErrors.has(metric.errorCode));
}
