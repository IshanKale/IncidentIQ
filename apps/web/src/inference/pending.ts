import type { AppSettings, PendingInvestigation } from "../types";

export const MAX_PENDING_INVESTIGATIONS = 20;
export const MAX_PENDING_ATTEMPTS = 3;

export interface ResumePolicy extends Pick<AppSettings, "cloudConsent" | "inferenceMode" | "outageSurvivalMode"> {
  online: boolean;
}

export function upsertPendingInvestigation(
  entries: PendingInvestigation[],
  entry: PendingInvestigation
): PendingInvestigation[] {
  return [...entries.filter((item) => item.incident.id !== entry.incident.id), entry]
    .sort((left, right) => left.queuedAt.localeCompare(right.queuedAt))
    .slice(-MAX_PENDING_INVESTIGATIONS);
}

export function nextResumableInvestigation(
  entries: readonly PendingInvestigation[],
  policy: ResumePolicy
): PendingInvestigation | undefined {
  if (!policy.online || policy.outageSurvivalMode || policy.inferenceMode === "private") return undefined;
  return entries.find((entry) => entry.attempts < MAX_PENDING_ATTEMPTS && (!entry.requiresCloudConsent || policy.cloudConsent));
}
