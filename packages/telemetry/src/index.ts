import type { Incident, RecoveryAction, Severity, TelemetryEvent } from "@incidentiq/contracts";

export interface OfflineJob {
  id: string;
  incidentId: string;
  createdAt: string;
  attempts: number;
  cloudConsentAtQueueTime: boolean;
}

export function normalizeEvent(input: Omit<TelemetryEvent, "id"> & { id?: string }): TelemetryEvent {
  const timestamp = new Date(input.timestamp).toISOString();
  const id = input.id?.trim() || stableId([timestamp, input.service, input.severity, input.eventType, input.message, input.traceId ?? ""]);
  return {
    ...input,
    id,
    timestamp,
    service: input.service.trim().toLowerCase(),
    message: input.message.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu, "�")
  };
}

export function classifySeverity(statusCode: number | undefined, durationMs: number | undefined): Severity {
  if (statusCode !== undefined && statusCode >= 500) return "error";
  if (statusCode !== undefined && statusCode >= 400) return "warn";
  if (durationMs !== undefined && durationMs >= 5_000) return "warn";
  return "info";
}

export function validateEvidence(incident: Incident): Incident {
  const eventIds = new Set(incident.eventIds);
  return {
    ...incident,
    evidence: incident.evidence.filter((evidence) => eventIds.has(evidence.eventId)),
    hypotheses: incident.hypotheses.map((hypothesis) => {
      const supportingEvidenceIds = hypothesis.supportingEvidenceIds.filter((id) => eventIds.has(id));
      return {
        ...hypothesis,
        supportingEvidenceIds,
        contradictoryEvidenceIds: hypothesis.contradictoryEvidenceIds.filter((id) => eventIds.has(id)),
        uncertainty: supportingEvidenceIds.length ? hypothesis.uncertainty : "unverified"
      };
    })
  };
}

export function isRecoveryAllowed(action: Pick<RecoveryAction, "type" | "target" | "approved">): boolean {
  if (!action.approved) return false;
  const targets: Record<RecoveryAction["type"], readonly string[]> = {
    "restore-dependency": ["database", "payments", "inventory"],
    "reset-latency": ["payments"],
    "clear-config-failure": ["payments", "orders"],
    "restore-service": ["database", "payments", "inventory", "orders"]
  };
  return targets[action.type].includes(action.target);
}

export function applyRetention<T extends { timestamp: string }>(items: readonly T[], days: number, maxItems: number, now = Date.now()): T[] {
  const cutoff = now - Math.max(0, days) * 86_400_000;
  return items.filter((item) => Date.parse(item.timestamp) >= cutoff).slice(-Math.max(0, maxItems));
}

export function nextOfflineJobs(jobs: readonly OfflineJob[], online: boolean, cloudConsent: boolean, maxAttempts = 3): OfflineJob[] {
  if (!online || !cloudConsent) return [];
  return jobs.filter((job) => job.cloudConsentAtQueueTime && job.attempts < maxAttempts);
}

export function incidentMarkdown(incident: Incident): string {
  const validated = validateEvidence(incident);
  const root = validated.hypotheses[0];
  return [
    `# Incident ${validated.id}`,
    "",
    `- Status: ${validated.status}`,
    `- Severity: ${validated.severity}`,
    `- Detected: ${validated.createdAt}`,
    `- Resolved: ${validated.resolvedAt ?? "Unresolved"}`,
    `- Affected services: ${validated.affectedServices.join(", ")}`,
    "",
    "## Probable root cause",
    "",
    root?.description ?? "No verified hypothesis.",
    "",
    "## Supporting evidence",
    "",
    ...validated.evidence.map((evidence) => `- ${evidence.eventId}: ${evidence.summary}`)
  ].join("\n");
}

function stableId(parts: readonly string[]): string {
  let hash = 2_166_136_261;
  for (const char of parts.join("\0")) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16_777_619);
  }
  return `evt-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}
