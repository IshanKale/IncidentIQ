import { beforeEach, describe, expect, it } from "vitest";
import { parseQuotaRetryDelayMs, quotaCircuitOpen } from "./engine";

describe("quota circuit", () => {
  beforeEach(() => localStorage.clear());

  it("parses provider retry windows with a 24 hour cap", () => {
    expect(parseQuotaRetryDelayMs(new Error("Please retry in 2h3m4.5s"))).toBe(7_384_500);
    expect(parseQuotaRetryDelayMs(new Error("Please retry in 72h"))).toBe(86_400_000);
  });

  it("reads a persisted unexpired circuit timestamp", () => {
    localStorage.setItem("incidentiq:cloud-quota-open-until:gemini-3.5-flash-lite", "2000");
    expect(quotaCircuitOpen(1_000)).toBe(true);
    expect(quotaCircuitOpen(3_000)).toBe(false);
  });
});
