import { describe, expect, it } from "vitest";
import { InferenceMode } from "firebase/ai";
import { decideInferenceRoute, SDK_MODE } from "./routing";

describe("decideInferenceRoute", () => {
  it("declares the same mode values as the Firebase SDK", () => {
    expect(SDK_MODE).toEqual(InferenceMode);
  });

  it("never permits cloud in private mode", () => {
    expect(decideInferenceRoute("private", true)).toMatchObject({
      sdkMode: InferenceMode.ONLY_ON_DEVICE,
      mayUseCloud: false,
      requiresSanitization: false
    });
  });

  it("uses official automatic fallback only after cloud consent", () => {
    expect(decideInferenceRoute("hybrid", true)).toMatchObject({
      sdkMode: InferenceMode.PREFER_ON_DEVICE,
      mayUseCloud: true,
      requiresSanitization: true
    });
  });

  it("keeps hybrid local without consent", () => {
    expect(decideInferenceRoute("hybrid", false).sdkMode).toBe(InferenceMode.ONLY_ON_DEVICE);
  });

  it("rejects explicit cloud mode without consent", () => {
    expect(() => decideInferenceRoute("cloud", false)).toThrow("CLOUD_CONSENT_REQUIRED");
  });
});
