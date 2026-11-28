import { describe, expect, it } from "vitest";
import type { Incident, InferenceMetric, TelemetryEvent } from "@incidentiq/contracts";
import { deepSanitize, eventsToNdjson } from "./exports";
import { buildIncidentReport, reportMarkdown } from "./incidentReport";

const events: TelemetryEvent[] = [
  { id: "e2", timestamp: "2026-11-28T10:00:02.000Z", service: "orders", severity: "error", message: "payments returned HTTP 503 | retry", eventType: "request_failed", metadata: {} },
  {
    id: "e1",
    timestamp: "2026-11-28T10:00:01.000Z",
    service: "payments",
    severity: "error",
    message: 'Rejected password="hunter22" Authorization: Bearer secret-token-value',
    eventType: "configuration_error",
    metadata: { note: "Bearer secret-token-value" }
  }
];

const incident: Incident = {
  id: "inc-1",
  title: "Checkout failing",
  severity: "error",
  status: "resolved",
  createdAt: "2026-11-28T10:00:01.000Z",
  resolvedAt: "2026-11-28T10:01:31.000Z",
  affectedServices: ["payments", "orders"],
  eventIds: ["e1", "e2", "gone"],
  evidence: [
    { id: "ev-1", eventId: "e1", summary: "Bearer secret-token-value rejected", deterministic: true },
    { id: "ev-2", eventId: "gone", summary: "evicted", deterministic: true }
  ],
  hypotheses: [
    {
      id: "h1",
      description: "payments is the probable origin.",
      affectedService: "payments",
      supportingEvidenceIds: ["e1"],
      contradictoryEvidenceIds: [],
      severity: "error",
      uncertainty: "low",
      verificationActions: ["Check the payments health endpoint."],
      alternatives: ["orders: Depends on failing payments."],
      source: "deterministic"
    }
  ],
  source: "connected"
};

const metrics: InferenceMetric[] = [
  { id: "m1", incidentId: "inc-1", stage: "log-analysis", source: "DETERMINISTIC", durationMs: 3, success: false, timestamp: "2026-11-28T10:00:05.000Z", redactedFieldCount: 0, errorCode: "QUOTA_EXHAUSTED" },
  { id: "m2", incidentId: "other", stage: "log-analysis", source: "IN_CLOUD", durationMs: 9, success: true, timestamp: "2026-11-28T10:00:05.000Z", redactedFieldCount: 0 }
];

describe("incident reports", () => {
  it("redacts secrets everywhere with consistent placeholders", () => {
    const report = buildIncidentReport({ incident, events, metrics, generatedAt: new Date("2026-11-28T11:00:00.000Z") });
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain("secret-token-value");
    expect(serialized).not.toContain("hunter22");
    expect(report.evidence[0]?.summary).toBe("[REDACTED_TOKEN_1] rejected");
    expect(report.timeline[0]?.metadata.note).toBe("[REDACTED_TOKEN_1]");
  });

  it("orders the timeline, marks missing evidence, and counts only this incident's inference", () => {
    const report = buildIncidentReport({ incident, events, metrics });
    expect(report.timeline.map((event) => event.id)).toEqual(["e1", "e2"]);
    expect(report.evidence.map((item) => item.verified)).toEqual([true, false]);
    expect(report.inferenceBySource).toEqual({ ON_DEVICE: 0, IN_CLOUD: 0, DETERMINISTIC: 1 });
  });

  it("renders Markdown with escaped table cells and resolution time", () => {
    const markdown = reportMarkdown(buildIncidentReport({ incident, events, metrics }));
    expect(markdown).toContain("- Time to resolve: 90 s");
    expect(markdown).toContain("**payments** (deterministic, uncertainty: low)");
    expect(markdown).toContain("payments returned HTTP 503 \\| retry");
    expect(markdown).toContain("| log-analysis | DETERMINISTIC | - | 3 ms | QUOTA_EXHAUSTED |");
    expect(markdown).toContain("`gone` missing from the buffer");
  });
});

describe("exports", () => {
  it("keeps JSON valid when a secret ends at a closing quote", () => {
    const lines = eventsToNdjson(events).split("\n");
    const parsed = lines.map((line) => JSON.parse(line) as TelemetryEvent);
    expect(parsed[1]?.message).not.toContain("hunter22");
    expect(deepSanitize({ list: ["user@example.com", 3, null] })).toEqual({ list: ["[REDACTED_EMAIL_1]", 3, null] });
  });
});
