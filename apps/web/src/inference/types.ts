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
}

export interface ModelReadiness {
  state: "unconfigured" | "idle" | "downloading" | "ready" | "unavailable" | "error";
  progress: number;
  message: string;
}
