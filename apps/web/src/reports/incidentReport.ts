import { DeterministicPrivacyFirewall } from "@incidentiq/privacy";
import type { Incident, InferenceMetric, TelemetryEvent } from "@incidentiq/contracts";
import { deepSanitize } from "./exports";

export interface ReportInput {
  incident: Incident;
  events: readonly TelemetryEvent[];
  metrics: readonly InferenceMetric[];
  generatedAt?: Date;
}

export interface IncidentReport {
  generatedAt: string;
  incident: Incident;
  timeline: TelemetryEvent[];
  evidence: Array<Incident["evidence"][number] & { verified: boolean }>;
  inference: { stage: InferenceMetric["stage"]; source: InferenceMetric["source"]; model?: string; durationMs: number; success: boolean; errorCode?: string }[];
  inferenceBySource: Record<InferenceMetric["source"], number>;
}

/**
 * The exportable record of one incident: timeline, evidence with its
 * verification status, hypotheses, and what actually ran inference. All
 * strings are redacted with one firewall so the same secret gets the same
 * placeholder everywhere in the file.
 */
export function buildIncidentReport({ incident, events, metrics, generatedAt = new Date() }: ReportInput): IncidentReport {
  const ids = new Set(incident.eventIds);
  const timeline = events.filter((event) => ids.has(event.id)).sort((left, right) => left.timestamp.localeCompare(right.timestamp));
  const present = new Set(timeline.map((event) => event.id));
  const own = metrics.filter((metric) => metric.incidentId === incident.id);
  const inferenceBySource = { ON_DEVICE: 0, IN_CLOUD: 0, DETERMINISTIC: 0 };
  for (const metric of own) inferenceBySource[metric.source] += 1;

  return deepSanitize(
    {
      generatedAt: generatedAt.toISOString(),
      incident,
      timeline,
      evidence: incident.evidence.map((item) => ({ ...item, verified: present.has(item.eventId) })),
      inference: own.map(({ stage, source, model, durationMs, success, errorCode }) => ({
        stage,
        source,
        ...(model ? { model } : {}),
        durationMs,
        success,
        ...(errorCode ? { errorCode } : {})
      })),
      inferenceBySource
    },
    new DeterministicPrivacyFirewall()
  );
}

export function reportMarkdown(report: IncidentReport): string {
  const { incident } = report;
  const lead = incident.hypotheses[0];
  const lines = [
    `# ${incident.title}`,
    "",
    `- ID: \`${incident.id}\``,
    `- Status: ${incident.status}`,
    `- Severity: ${incident.severity}`,
    `- Source: ${incident.source === "hosted-replay" ? "hosted replay (synthetic)" : "connected collector"}`,
    `- Detected: ${incident.createdAt}`,
    `- Resolved: ${incident.resolvedAt ?? "unresolved"}`,
    ...(incident.resolvedAt ? [`- Time to resolve: ${duration(incident.createdAt, incident.resolvedAt)}`] : []),
    `- Affected services: ${incident.affectedServices.join(", ")}`,
    `- Generated: ${report.generatedAt}`,
    "",
    "## Probable root cause",
    "",
    lead ? `**${lead.affectedService}** (${lead.source === "ai" ? "AI" : "deterministic"}, uncertainty: ${lead.uncertainty})` : "No hypothesis yet.",
    ...(lead ? ["", lead.description] : []),
    ...section("Verification steps", lead?.verificationActions ?? []),
    ...section("Alternatives", lead?.alternatives ?? []),
    "",
    "## Timeline",
    "",
    "| Time | Service | Severity | Message |",
    "|---|---|---|---|",
    ...report.timeline.map((event) => `| ${event.timestamp} | ${event.service} | ${event.severity} | ${cell(event.message)} |`),
    "",
    "## Evidence",
    "",
    ...report.evidence.map((item) => `- \`${item.eventId}\` ${item.verified ? "verified" : "missing from the buffer"}: ${item.summary}`),
    "",
    "## Inference",
    "",
    `On device: ${report.inferenceBySource.ON_DEVICE}. Cloud: ${report.inferenceBySource.IN_CLOUD}. Deterministic fallback: ${report.inferenceBySource.DETERMINISTIC}.`,
    ...(report.inference.length
      ? [
          "",
          "| Stage | Source | Model | Duration | Result |",
          "|---|---|---|---|---|",
          ...report.inference.map(
            (item) => `| ${item.stage} | ${item.source} | ${item.model ?? "-"} | ${item.durationMs} ms | ${item.success ? "ok" : (item.errorCode ?? "failed")} |`
          )
        ]
      : []),
    "",
    "Values that matched secret or personal-data patterns are replaced with `[REDACTED_*]` placeholders.",
    ""
  ];
  return lines.join("\n");
}

function section(title: string, items: readonly string[]): string[] {
  return items.length ? ["", `### ${title}`, "", ...items.map((item) => `- ${item}`)] : [];
}

function cell(text: string): string {
  return text.replace(/\|/gu, "\\|").replace(/\s*\n\s*/gu, " ");
}

function duration(from: string, to: string): string {
  const seconds = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1_000));
  return seconds < 120 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
}
