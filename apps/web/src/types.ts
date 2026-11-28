import type { Incident, InferenceMetric, InferenceModeSetting, Service, TelemetryEvent } from "@incidentiq/contracts";
import type { InvestigationResult } from "./inference/types";

export type AppSettings = {
  inferenceMode: InferenceModeSetting;
  cloudConsent: boolean;
  retentionDays: number;
  collectorUrl: string;
  theme: "dark" | "light";
  outageSurvivalMode: boolean;
};

export type TelemetrySource = "hosted-replay" | "connected";
export type CollectorStatus = "idle" | "connecting" | "connected" | "error";

export type PendingInvestigation = {
  incident: Incident;
  events: TelemetryEvent[];
  queuedAt: string;
  attempts: number;
  requiresCloudConsent: boolean;
};

export type PersistedInvestigation = {
  incidentId: string;
  result: InvestigationResult;
  updatedAt: string;
};

export type HydratedState = {
  incidents: Incident[];
  events: TelemetryEvent[];
  metrics: InferenceMetric[];
  investigations: PersistedInvestigation[];
  pending: PendingInvestigation[];
  settings?: AppSettings;
};

export type AppState = {
  services: Service[];
  events: TelemetryEvent[];
  incidents: Incident[];
  metrics: InferenceMetric[];
  settings: AppSettings;
  source: "hosted-replay" | "connected";
};
