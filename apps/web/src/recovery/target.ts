import type { Incident } from "@incidentiq/contracts";

const RECOVERABLE_TARGETS = ["database", "payments", "inventory", "orders"] as const;
export type RecoveryTarget = (typeof RECOVERABLE_TARGETS)[number];

/**
 * Picks the sandbox target for an approved recovery: the leading hypothesis
 * when it names an allowlisted service, otherwise the first allowlisted
 * service the evidence mentions, otherwise an affected allowlisted service.
 */
export function recoveryTarget(incident: Incident): RecoveryTarget | undefined {
  const allowed = (value: string | undefined) => RECOVERABLE_TARGETS.find((target) => target === value);
  const lead = allowed(incident.hypotheses[0]?.affectedService);
  if (lead) return lead;
  const evidence = incident.evidence.map((item) => item.summary.toLowerCase()).join(" ");
  return RECOVERABLE_TARGETS.find((target) => evidence.includes(target)) ?? incident.affectedServices.map(allowed).find(Boolean);
}
