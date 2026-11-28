import type { TelemetryEvent } from "@incidentiq/contracts";
import type { InvestigationStage } from "./types";

const failureTerms = ["timeout", "refused", "unavailable", "failed", "error", "deadlock", "latency"];

export function deterministicSummary(stage: InvestigationStage, events: TelemetryEvent[]): string {
  const severe = events.filter((event) => event.severity === "error" || event.severity === "critical");
  const services = [...new Set(severe.map((event) => event.service))];
  const patterns = failureTerms.filter((term) =>
    severe.some((event) => event.message.toLowerCase().includes(term))
  );
  const serviceText = services.length ? services.join(", ") : "no confirmed service";
  const patternText = patterns.length ? patterns.join(", ") : "no common failure keyword";
  return `${stage}: deterministic analysis found ${severe.length} severe events across ${serviceText}; patterns: ${patternText}.`;
}
