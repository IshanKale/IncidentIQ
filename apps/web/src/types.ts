import type { InferenceModeSetting } from "@incidentiq/contracts";

export type AppSettings = {
  inferenceMode: InferenceModeSetting;
  cloudConsent: boolean;
  retentionDays: number;
  collectorUrl: string;
  theme: "dark" | "light";
};

export type TelemetrySource = "hosted-replay" | "connected";
export type CollectorStatus = "idle" | "connecting" | "connected" | "polling" | "error";
