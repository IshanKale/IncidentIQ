import type { RecoveryProposal } from "@incidentiq/telemetry/root-cause";
import type {
  Evidence,
  Hypothesis,
  Incident,
  InferenceMetric,
  InferenceModeSetting,
  TelemetryEvent
} from "@incidentiq/contracts";

export type InvestigationStage = InferenceMetric["stage"];

export interface SanitizationResult {
  sanitized: string;
  redactedCount: number;
  safeForCloud: boolean;
}

export interface PrivacyFirewall {
  sanitize(input: string): SanitizationResult;
}

export interface InferenceRequest {
  incidentId: string;
  stage: InvestigationStage;
  prompt: string;
  mode: InferenceModeSetting;
  cloudConsent: boolean;
}

export interface InferenceResult {
  text: string;
  source: "ON_DEVICE" | "IN_CLOUD" | "DETERMINISTIC";
  metric: InferenceMetric;
  deterministicFallback: boolean;
}

export interface InvestigationContext {
  incident: Incident;
  events: TelemetryEvent[];
  mode: InferenceModeSetting;
  cloudConsent: boolean;
}

export interface StageConclusion {
  stage: InvestigationStage;
  summary: string;
  evidenceIds: string[];
  actions: string[];
  hypotheses: Hypothesis[];
  source: InferenceResult["source"];
}

export interface InvestigationResult {
  incidentId: string;
  stages: StageConclusion[];
  metrics: InferenceMetric[];
  evidence: Evidence[];
  completed: boolean;
  /** Final ranked hypotheses: AI conclusions when they cite real evidence, otherwise the deterministic ranking. */
  hypotheses: Hypothesis[];
  /** Allowlisted sandbox action for the leading hypothesis, if one fits. Never executed without approval. */
  recovery: RecoveryProposal | undefined;
  /** Model calls made, and the error that stopped further calls, if any. */
  ai: { calls: number; stoppedBy: string | undefined };
}

export interface ModelReadiness {
  state: "unconfigured" | "idle" | "downloading" | "ready" | "unavailable" | "error";
  progress: number;
  message: string;
}
