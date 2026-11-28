import type { InferenceModeSetting } from "@incidentiq/contracts";
import { InferenceMode } from "firebase/ai";

export interface RouteDecision {
  sdkMode: InferenceMode;
  requiresSanitization: boolean;
  mayUseCloud: boolean;
  reason: string;
}

export function decideInferenceRoute(mode: InferenceModeSetting, cloudConsent: boolean): RouteDecision {
  if (mode === "private") {
    return {
      sdkMode: InferenceMode.ONLY_ON_DEVICE,
      requiresSanitization: false,
      mayUseCloud: false,
      reason: "Private mode forbids cloud fallback."
    };
  }
  if (mode === "cloud") {
    if (!cloudConsent) throw new Error("CLOUD_CONSENT_REQUIRED");
    return {
      sdkMode: InferenceMode.ONLY_IN_CLOUD,
      requiresSanitization: true,
      mayUseCloud: true,
      reason: "Cloud mode was explicitly authorized."
    };
  }
  if (!cloudConsent) {
    return {
      sdkMode: InferenceMode.ONLY_ON_DEVICE,
      requiresSanitization: false,
      mayUseCloud: false,
      reason: "Hybrid cloud fallback is disabled until consent is granted."
    };
  }
  return {
    sdkMode: InferenceMode.PREFER_ON_DEVICE,
    requiresSanitization: true,
    mayUseCloud: true,
    reason: "Hybrid mode prefers Gemini Nano and permits sanitized cloud fallback."
  };
}
