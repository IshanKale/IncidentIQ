import { useEffect, useReducer } from "react";
import {
  incidentSchema,
  serviceSchema,
  telemetryEventSchema,
  type CollectorSnapshot,
  type Incident,
  type Service,
  type TelemetryEvent
} from "@incidentiq/contracts";
import { collectorEndpoint, fetchCollectorSnapshot } from "../services/collector";
import { readCollectorStream, type StreamMessage } from "../services/collectorStream";
import type { CollectorStatus } from "../types";

const MAX_EVENTS = 2_000;
const MAX_INCIDENTS = 100;
export const POLL_INTERVAL_MS = 5_000;
const MAX_RETRY_MS = 30_000;

export interface FeedState {
  status: CollectorStatus;
  message: string;
  events: TelemetryEvent[];
  services: Service[];
  incidents: Incident[];
}

export type FeedAction =
  | { type: "reset"; message: string }
  | { type: "status"; status: CollectorStatus; message: string }
  | { type: "snapshot"; snapshot: CollectorSnapshot }
  | { type: "telemetry"; event: TelemetryEvent }
  | { type: "service"; service: Service }
  | { type: "incident"; incident: Incident };

export const initialFeed: FeedState = { status: "idle", message: "Collector not contacted.", events: [], services: [], incidents: [] };

export function feedReducer(state: FeedState, action: FeedAction): FeedState {
  switch (action.type) {
    case "reset":
      return { ...initialFeed, status: "connecting", message: action.message };
    case "status":
      return state.status === action.status && state.message === action.message ? state : { ...state, status: action.status, message: action.message };
    case "snapshot":
      return {
        ...state,
        events: action.snapshot.events.slice(-MAX_EVENTS),
        services: action.snapshot.services,
        incidents: action.snapshot.incidents.slice(-MAX_INCIDENTS)
      };
    case "telemetry":
      if (state.events.some((event) => event.id === action.event.id)) return state;
      return { ...state, events: [...state.events, action.event].slice(-MAX_EVENTS) };
    case "service":
      return { ...state, services: upsert(state.services, action.service) };
    case "incident":
      return { ...state, incidents: upsert(state.incidents, action.incident).slice(-MAX_INCIDENTS) };
  }
}

/** Converts a stream message into a reducer action, ignoring anything that fails the shared contracts. */
export function streamAction(message: StreamMessage): FeedAction | undefined {
  let data: unknown;
  try {
    data = JSON.parse(message.data);
  } catch {
    return undefined;
  }
  if (message.event === "telemetry") {
    const parsed = telemetryEventSchema.safeParse(data);
    return parsed.success ? { type: "telemetry", event: parsed.data } : undefined;
  }
  if (message.event === "service") {
    const parsed = serviceSchema.safeParse(data);
    return parsed.success ? { type: "service", service: parsed.data } : undefined;
  }
  if (message.event === "incident") {
    const parsed = incidentSchema.safeParse(data);
    return parsed.success ? { type: "incident", incident: parsed.data } : undefined;
  }
  return undefined;
}

/**
 * Live view of the collector. It subscribes to the server-sent event stream
 * and loads the snapshot after the subscription opens, so nothing published
 * in between is lost. If the stream is unavailable (for example a collector
 * without CORS headers on `/v1/stream`), it polls the snapshot and retries the
 * stream with exponential backoff.
 */
export function useCollectorFeed(enabled: boolean, baseUrl: string, token: string): FeedState {
  const [state, dispatch] = useReducer(feedReducer, initialFeed);

  useEffect(() => {
    if (!enabled) return;
    dispatch({ type: "reset", message: `Connecting to ${baseUrl}…` });
    const controller = new AbortController();
    const { signal } = controller;
    let lastEventId: string | undefined;
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;

    const refresh = async (): Promise<boolean> => {
      try {
        dispatch({ type: "snapshot", snapshot: await fetchCollectorSnapshot(baseUrl, token, signal) });
        return true;
      } catch (error) {
        if (!signal.aborted) dispatch({ type: "status", status: "error", message: describe(error) });
        return false;
      }
    };
    const poll = async () => {
      if (await refresh()) dispatch({ type: "status", status: "polling", message: `Live stream unavailable; refreshing every ${POLL_INTERVAL_MS / 1_000} seconds.` });
    };
    const apply = (message: StreamMessage) => {
      if (message.event === "reset") void refresh();
      const action = streamAction(message);
      if (action) dispatch(action);
    };

    const connect = async () => {
      let queue: StreamMessage[] | undefined = [];
      try {
        await readCollectorStream(collectorEndpoint(baseUrl, "/v1/stream"), token, {
          lastEventId,
          signal,
          onOpen: () => {
            attempt = 0;
            clearInterval(pollTimer);
            pollTimer = undefined;
            void refresh().then((ok) => {
              if (ok) dispatch({ type: "status", status: "connected", message: `Live stream from ${baseUrl}.` });
              for (const message of queue ?? []) apply(message);
              queue = undefined;
            });
          },
          onMessage: (message) => {
            if (message.id) lastEventId = message.id;
            if (queue) queue.push(message);
            else apply(message);
          }
        });
      } catch {
        // Handled below: fall back to polling and retry.
      }
      if (signal.aborted) return;
      await poll();
      pollTimer ??= setInterval(() => void poll(), POLL_INTERVAL_MS);
      retryTimer = setTimeout(() => void connect(), Math.min(MAX_RETRY_MS, 1_000 * 2 ** attempt));
      attempt += 1;
    };

    void connect();
    return () => {
      controller.abort();
      clearInterval(pollTimer);
      clearTimeout(retryTimer);
    };
  }, [baseUrl, enabled, token]);

  return state;
}

function upsert<T extends { id: string }>(items: readonly T[], item: T): T[] {
  const index = items.findIndex((existing) => existing.id === item.id);
  if (index === -1) return [...items, item];
  const next = [...items];
  next[index] = item;
  return next;
}

function describe(error: unknown): string {
  if (error instanceof DOMException && error.name === "TimeoutError") return "Collector did not respond within 5 seconds.";
  if (error instanceof TypeError) return "Collector unreachable. Check the URL and that the collector allows this origin.";
  return error instanceof Error ? error.message : "Collector connection failed.";
}
