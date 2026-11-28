import { afterEach, describe, expect, it, vi } from "vitest";
import { executeCollectorRecovery, fetchCollectorSnapshot } from "./collector";

afterEach(() => vi.unstubAllGlobals());
describe("collector client", () => {
  it("uses explicit token and validates a snapshot", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ events: [], services: [], incidents: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchCollectorSnapshot("http://localhost:8787", "test-token")).resolves.toEqual({ events: [], services: [], incidents: [] });
    expect(fetchMock).toHaveBeenCalledWith("http://localhost:8787/v1/snapshot", expect.objectContaining({ headers: { "x-incidentiq-token": "test-token" } }));
  });

  it("rejects malformed collector data", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ events: "bad" }), { status: 200 })));
    await expect(fetchCollectorSnapshot("http://localhost:8787", "token")).rejects.toThrow("invalid snapshot");
  });

  it("returns sustained recovery verification truthfully", async () => {
    const result = { result: "succeeded", verification: { status: "passed", passedChecks: 3, requiredChecks: 3, completedAt: "2026-11-29T00:00:00.000Z" } };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(result), { status: 200 })));
    await expect(executeCollectorRecovery("http://localhost:8787", "token", { incidentId: "inc-1", type: "restore-service", target: "payments" })).resolves.toEqual(result);
  });
});
