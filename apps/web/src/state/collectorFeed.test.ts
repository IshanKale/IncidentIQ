import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TelemetryEvent } from "@incidentiq/contracts";
import { feedReducer, initialFeed, streamAction, useCollectorFeed } from "./collectorFeed";

const event: TelemetryEvent = {
  id: "evt-1",
  timestamp: "2026-11-28T10:00:00.000Z",
  service: "payments",
  severity: "error",
  message: "timeout",
  eventType: "dependency_timeout",
  metadata: {}
};
const snapshot = { events: [event], services: [], incidents: [] };

afterEach(() => {
  vi.unstubAllGlobals();
});

function streamResponse(text: string): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(text));
      // Leave the stream open like a live collector.
    }
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

describe("feedReducer", () => {
  it("deduplicates telemetry and upserts incidents and services", () => {
    let state = feedReducer(initialFeed, { type: "snapshot", snapshot });
    state = feedReducer(state, { type: "telemetry", event });
    expect(state.events).toHaveLength(1);
    const service = { id: "payments", name: "payments", health: "down" as const, dependencies: [], lastSeen: event.timestamp };
    state = feedReducer(state, { type: "service", service });
    state = feedReducer(state, { type: "service", service: { ...service, health: "healthy" } });
    expect(state.services).toEqual([{ ...service, health: "healthy" }]);
  });

  it("keeps the same state object when the status does not change", () => {
    const state = feedReducer(initialFeed, { type: "status", status: "idle", message: initialFeed.message });
    expect(state).toBe(initialFeed);
  });
});

describe("streamAction", () => {
  it("drops messages that fail the shared contracts", () => {
    expect(streamAction({ event: "telemetry", data: JSON.stringify(event), id: "1" })).toEqual({ type: "telemetry", event });
    expect(streamAction({ event: "telemetry", data: '{"id":"x"}', id: "2" })).toBeUndefined();
    expect(streamAction({ event: "incident", data: "not json", id: "3" })).toBeUndefined();
  });
});

describe("useCollectorFeed", () => {
  it("loads the snapshot after subscribing and applies streamed events", async () => {
    const next = { ...event, id: "evt-2", message: "second" };
    const fetchMock = vi.fn(async (url: string) =>
      url.endsWith("/v1/stream")
        ? streamResponse(`id: 1\nevent: telemetry\ndata: ${JSON.stringify(next)}\n\n`)
        : new Response(JSON.stringify(snapshot), { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);
    const { result, unmount } = renderHook(() => useCollectorFeed(true, "http://localhost:8787", "token"));
    await waitFor(() => expect(result.current.status).toBe("connected"));
    await waitFor(() => expect(result.current.events.map((item) => item.id)).toEqual(["evt-1", "evt-2"]));
    expect(fetchMock.mock.calls[0]?.[0]).toBe("http://localhost:8787/v1/stream");
    unmount();
  });

  it("falls back to polling when the stream is unavailable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.endsWith("/v1/stream")) throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify(snapshot), { status: 200 });
      })
    );
    const { result, unmount } = renderHook(() => useCollectorFeed(true, "http://localhost:8787", "token"));
    await waitFor(() => expect(result.current.status).toBe("polling"));
    expect(result.current.events).toEqual([event]);
    unmount();
  });

  it("reports the collector's error text", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 })));
    const { result, unmount } = renderHook(() => useCollectorFeed(true, "http://localhost:8787", "bad"));
    await waitFor(() => expect(result.current).toMatchObject({ status: "error", message: "Collector token rejected" }));
    unmount();
  });

  it("does nothing while disabled", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useCollectorFeed(false, "http://localhost:8787", "token"));
    expect(result.current.status).toBe("idle");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
