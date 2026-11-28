import type { Incident, InferenceMetric, InferenceModeSetting, Service, TelemetryEvent } from "@incidentiq/contracts";

export type AppSettings = {
  inferenceMode: InferenceModeSetting;
  cloudConsent: boolean;
  retentionDays: number;
  collectorUrl: string;
  theme: "dark" | "light";
};

export type TelemetrySource = "hosted-replay" | "connected";
export type CollectorStatus = "idle" | "connecting" | "connected" | "error";

export type AppState = {
  services: Service[];
  events: TelemetryEvent[];
  incidents: Incident[];
  metrics: InferenceMetric[];
  settings: AppSettings;
  source: "hosted-replay" | "connected";
};
