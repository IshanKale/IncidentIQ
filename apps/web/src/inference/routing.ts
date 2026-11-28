import type { InferenceModeSetting } from "@incidentiq/contracts";
import type { InferenceMode } from "firebase/ai";

/**
 * Firebase `InferenceMode` values. Declared locally so routing does not pull
 * the Firebase SDK into the initial bundle; `routing.test.ts` checks they
 * match the SDK.
 */
export const SDK_MODE = {
  PREFER_ON_DEVICE: "prefer_on_device",
  ONLY_ON_DEVICE: "only_on_device",
  ONLY_IN_CLOUD: "only_in_cloud",
  PREFER_IN_CLOUD: "prefer_in_cloud"
} as const satisfies Record<string, InferenceMode>;

export interface RouteDecision {
  sdkMode: InferenceMode;
  requiresSanitization: boolean;
  mayUseCloud: boolean;
  reason: string;
}

export function decideInferenceRoute(mode: InferenceModeSetting, cloudConsent: boolean): RouteDecision {
  if (mode === "private") {
    return {
      sdkMode: SDK_MODE.ONLY_ON_DEVICE,
      requiresSanitization: false,
      mayUseCloud: false,
      reason: "Private mode forbids cloud fallback."
    };
  }
  if (mode === "cloud") {
    if (!cloudConsent) throw new Error("CLOUD_CONSENT_REQUIRED");
    return {
      sdkMode: SDK_MODE.ONLY_IN_CLOUD,
      requiresSanitization: true,
      mayUseCloud: true,
      reason: "Cloud mode was explicitly authorized."
    };
  }
  if (!cloudConsent) {
    return {
      sdkMode: SDK_MODE.ONLY_ON_DEVICE,
      requiresSanitization: false,
      mayUseCloud: false,
      reason: "Hybrid cloud fallback is disabled until consent is granted."
    };
  }
  return {
    sdkMode: SDK_MODE.PREFER_ON_DEVICE,
    requiresSanitization: true,
    mayUseCloud: true,
    reason: "Hybrid mode prefers Gemini Nano and permits sanitized cloud fallback."
  };
}
