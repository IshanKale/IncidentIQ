import { describe, expect, it, vi } from "vitest";
import { DeterministicPrivacyFirewall } from "@incidentiq/privacy";
import { classifyInferenceError, HybridInferenceEngine, type EngineOptions } from "./engine";
import type { InferenceRequest } from "./types";

const request: InferenceRequest = { incidentId: "inc-1", stage: "log-analysis", prompt: "Bearer abcdefghijklmnop failed", mode: "cloud", cloudConsent: true };

function aiError(code: string, message: string, status?: number) {
  return Object.assign(new Error(message), { code, ...(status ? { customErrorData: { status } } : {}) });
}

/** Builds an engine whose Firebase SDK returns the given generateContent behavior. */
function engineWith(generateContent: (prompt: string) => Promise<unknown>, options: EngineOptions = {}) {
  const getGenerativeModel = vi.fn(() => ({ generateContent }));
  const loadSdk = vi.fn(async () => ({ ai: { getGenerativeModel }, services: { ai: {} } }) as never);
  return { engine: new HybridInferenceEngine(new DeterministicPrivacyFirewall(), { isConfigured: () => true, loadSdk, ...options }), loadSdk, getGenerativeModel };
}

describe("classifyInferenceError", () => {
  it.each([
    [aiError("fetch-error", "Error fetching: [429 Too Many Requests]", 429), "QUOTA_EXHAUSTED"],
    [aiError("fetch-error", "Firebase App Check token is invalid", 401), "APP_CHECK_FAILED"],
    [aiError("fetch-error", "Forbidden", 403), "PERMISSION_DENIED"],
    [aiError("api-not-enabled", "The Firebase AI SDK requires the Firebase AI API"), "API_NOT_ENABLED"],
    [aiError("api-not-enabled", "Local LanguageModel API not available in this environment."), "DEVICE_MODEL_UNAVAILABLE"],
    [aiError("unsupported", "Inference mode is ONLY_ON_DEVICE, but an on-device model is not available."), "DEVICE_MODEL_UNAVAILABLE"],
    [aiError("error", "Error fetching from https://x: Failed to fetch"), "NETWORK_UNAVAILABLE"],
    [aiError("fetch-error", "Server error", 503), "HTTP_503"],
    [new DOMException("timed out", "AbortError"), "REQUEST_TIMEOUT"],
    [new Error("CLOUD_CONSENT_REQUIRED"), "CLOUD_CONSENT_REQUIRED"]
  ])("maps %s", (error, code) => {
    expect(classifyInferenceError(error, true)).toBe(code);
  });

  it("reports offline as a network failure", () => {
    expect(classifyInferenceError(new Error("anything"), false)).toBe("NETWORK_UNAVAILABLE");
  });
});

describe("HybridInferenceEngine", () => {
  it("does not load Firebase when it is not configured", async () => {
    const { engine, loadSdk } = engineWith(async () => ({}), { isConfigured: () => false });
    const result = await engine.generate(request);
    expect(result.metric.errorCode).toBe("FIREBASE_NOT_CONFIGURED");
    expect(loadSdk).not.toHaveBeenCalled();
  });

  it("sends only sanitized prompts and reports the SDK source", async () => {
    const generateContent = vi.fn(async (_prompt: string) => ({ response: { inferenceSource: "in_cloud", text: () => "{}" } }));
    const { engine } = engineWith(generateContent);
    const result = await engine.generate(request);
    expect(generateContent.mock.calls[0]?.[0]).not.toContain("abcdefghijklmnop");
    expect(result).toMatchObject({ source: "IN_CLOUD", deterministicFallback: false, metric: { model: "gemini-3.8-flash", redactedFieldCount: 1 } });
  });

  it("stops calling the cloud for a cooldown after a quota error", async () => {
    let now = 0;
    const generateContent = vi.fn(async () => {
      throw aiError("fetch-error", "quota", 429);
    });
    const { engine } = engineWith(generateContent, { now: () => now });
    await engine.generate(request);
    await engine.generate(request);
    expect(generateContent).toHaveBeenCalledTimes(1);
    now += 11 * 60_000;
    await engine.generate(request);
    expect(generateContent).toHaveBeenCalledTimes(2);
  });

  it("rejects responses without a known inference source", async () => {
    const { engine } = engineWith(async () => ({ response: { text: () => "{}" } }));
    expect((await engine.generate(request)).metric.errorCode).toBe("UNKNOWN_INFERENCE_SOURCE");
  });
});
