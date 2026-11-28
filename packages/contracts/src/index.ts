import { z } from "zod";

export const severitySchema = z.enum(["debug", "info", "warn", "error", "critical"]);
export type Severity = z.infer<typeof severitySchema>;

export const telemetryEventSchema = z.object({
  id: z.string().min(1).max(128),
  timestamp: z.string().datetime(),
  service: z.string().min(1).max(80),
  severity: severitySchema,
  message: z.string().min(1).max(16_384),
  traceId: z.string().max(128).optional(),
  spanId: z.string().max(128).optional(),
  eventType: z.string().min(1).max(80),
  metadata: z.record(z.string(), z.unknown()).default({})
});
export type TelemetryEvent = z.infer<typeof telemetryEventSchema>;

export const serviceSchema = z.object({
  id: z.string(),
  name: z.string(),
  health: z.enum(["healthy", "degraded", "down", "unknown"]),
  dependencies: z.array(z.string()),
  lastSeen: z.string().datetime()
});
export type Service = z.infer<typeof serviceSchema>;

export const evidenceSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  summary: z.string(),
  deterministic: z.boolean()
});
export type Evidence = z.infer<typeof evidenceSchema>;

export const hypothesisSchema = z.object({
  id: z.string(),
  description: z.string(),
  affectedService: z.string(),
  supportingEvidenceIds: z.array(z.string()),
  contradictoryEvidenceIds: z.array(z.string()),
  severity: severitySchema,
  uncertainty: z.enum(["low", "medium", "high", "unverified"]),
  verificationActions: z.array(z.string()),
  alternatives: z.array(z.string()),
  source: z.enum(["deterministic", "ai"])
});
export type Hypothesis = z.infer<typeof hypothesisSchema>;

export const incidentSchema = z.object({
  id: z.string(),
  title: z.string(),
  severity: severitySchema,
  status: z.enum(["investigating", "identified", "recovering", "resolved"]),
  createdAt: z.string().datetime(),
  resolvedAt: z.string().datetime().optional(),
  affectedServices: z.array(z.string()),
  eventIds: z.array(z.string()),
  evidence: z.array(evidenceSchema),
  hypotheses: z.array(hypothesisSchema),
  source: z.enum(["hosted-replay", "connected"])
});
export type Incident = z.infer<typeof incidentSchema>;

export const inferenceModeSchema = z.enum(["hybrid", "private", "cloud"]);
export type InferenceModeSetting = z.infer<typeof inferenceModeSchema>;
export const inferenceSourceSchema = z.enum(["ON_DEVICE", "IN_CLOUD", "DETERMINISTIC"]);

export const inferenceMetricSchema = z.object({
  id: z.string(),
  incidentId: z.string(),
  stage: z.enum(["log-analysis", "root-cause", "debugging", "recovery", "verification"]),
  source: inferenceSourceSchema,
  model: z.string().optional(),
  durationMs: z.number().nonnegative(),
  success: z.boolean(),
  timestamp: z.string().datetime(),
  redactedFieldCount: z.number().int().nonnegative(),
  errorCode: z.string().optional()
});
export type InferenceMetric = z.infer<typeof inferenceMetricSchema>;

export const recoveryActionSchema = z.object({
  id: z.string(),
  incidentId: z.string(),
  type: z.enum(["restore-dependency", "reset-latency", "clear-config-failure", "restore-service"]),
  target: z.string(),
  reason: z.string(),
  approved: z.boolean(),
  approvedAt: z.string().datetime().optional(),
  result: z.enum(["pending", "succeeded", "failed"]).default("pending")
});
export type RecoveryAction = z.infer<typeof recoveryActionSchema>;

export const collectorSnapshotSchema = z.object({
  events: z.array(telemetryEventSchema),
  services: z.array(serviceSchema),
  incidents: z.array(incidentSchema)
});
export type CollectorSnapshot = z.infer<typeof collectorSnapshotSchema>;
