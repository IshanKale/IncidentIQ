import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchCollectorSnapshot } from "./collector";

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
});
