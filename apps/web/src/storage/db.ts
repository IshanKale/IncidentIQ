import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Incident, InferenceMetric, TelemetryEvent } from "@incidentiq/contracts";
import type { InvestigationResult } from "../inference/types";
import type { AppSettings } from "../types";

const DB_NAME = "incidentiq";
const DB_VERSION = 2;
const MAX_EVENTS = 2_000;
const MAX_INCIDENTS = 100;
const MAX_METRICS = 500;
const DAY_MS = 86_400_000;

interface IncidentIQDB extends DBSchema {
  incidents: { key: string; value: Incident; indexes: { createdAt: string } };
  telemetry: { key: string; value: TelemetryEvent; indexes: { timestamp: string } };
  metrics: { key: string; value: InferenceMetric; indexes: { timestamp: string } };
  investigations: { key: string; value: InvestigationResult };
  settings: { key: string; value: AppSettings };
}

export interface StoredHistory {
  incidents: Incident[];
  events: TelemetryEvent[];
  metrics: InferenceMetric[];
  investigations: InvestigationResult[];
}

let connection: Promise<IDBPDatabase<IncidentIQDB>> | undefined;

/** One shared connection; the previous code opened a new one on every call. */
function database(): Promise<IDBPDatabase<IncidentIQDB>> {
  connection ??= openDB<IncidentIQDB>(DB_NAME, DB_VERSION, {
    upgrade(db, oldVersion, _newVersion, transaction) {
      if (oldVersion < 1) {
        db.createObjectStore("incidents", { keyPath: "id" });
        db.createObjectStore("telemetry", { keyPath: "id" }).createIndex("timestamp", "timestamp");
        db.createObjectStore("metrics", { keyPath: "id" });
        db.createObjectStore("settings");
      }
      if (oldVersion < 2) {
        transaction.objectStore("incidents").createIndex("createdAt", "createdAt");
        transaction.objectStore("metrics").createIndex("timestamp", "timestamp");
        db.createObjectStore("investigations", { keyPath: "incidentId" });
      }
    },
    blocking() {
      // Another tab is upgrading the schema; release this connection so it can.
      void connection?.then((db) => db.close());
      connection = undefined;
    }
  });
  return connection;
}

export async function persistIncident(incident: Incident, events: readonly TelemetryEvent[]): Promise<void> {
  const db = await database();
  const tx = db.transaction(["incidents", "telemetry"], "readwrite");
  await Promise.all([
    tx.objectStore("incidents").put(incident),
    ...events.slice(-MAX_EVENTS).map((event) => tx.objectStore("telemetry").put(event)),
    tx.done
  ]);
}

export async function persistInvestigation(result: InvestigationResult): Promise<void> {
  const db = await database();
  const tx = db.transaction(["investigations", "metrics"], "readwrite");
  await Promise.all([
    tx.objectStore("investigations").put(result),
    ...result.metrics.map((metric) => tx.objectStore("metrics").put(metric)),
    tx.done
  ]);
}

export async function persistSettings(settings: AppSettings): Promise<void> {
  await (await database()).put("settings", settings, "current");
}

export async function loadSettings(): Promise<Partial<AppSettings> | undefined> {
  return (await database()).get("settings", "current");
}

/**
 * Restores incident history for one telemetry source, newest incidents last.
 * Only events referenced by the restored incidents come back, so a replay
 * session never shows connected-collector telemetry and the reverse.
 */
export async function loadHistory(source: Incident["source"]): Promise<StoredHistory> {
  const db = await database();
  const incidents = (await db.getAllFromIndex("incidents", "createdAt")).filter((incident) => incident.source === source).slice(-MAX_INCIDENTS);
  const ids = new Set(incidents.map((incident) => incident.id));
  const eventIds = new Set(incidents.flatMap((incident) => incident.eventIds));
  const [events, metrics, investigations] = await Promise.all([
    db.getAllFromIndex("telemetry", "timestamp"),
    db.getAllFromIndex("metrics", "timestamp"),
    db.getAll("investigations")
  ]);
  return {
    incidents,
    events: events.filter((event) => eventIds.has(event.id)).slice(-MAX_EVENTS),
    metrics: metrics.filter((metric) => ids.has(metric.incidentId)).slice(-MAX_METRICS),
    investigations: investigations.filter((investigation) => ids.has(investigation.incidentId))
  };
}

export async function clearLocalData(): Promise<void> {
  const db = await database();
  const tx = db.transaction(["incidents", "telemetry", "metrics", "investigations"], "readwrite");
  await Promise.all([
    tx.objectStore("incidents").clear(),
    tx.objectStore("telemetry").clear(),
    tx.objectStore("metrics").clear(),
    tx.objectStore("investigations").clear(),
    tx.done
  ]);
}

/** Deletes everything older than the retention window and caps each store. */
export async function enforceRetention(days: number, now = Date.now()): Promise<void> {
  const db = await database();
  const cutoff = new Date(now - Math.max(0, days) * DAY_MS).toISOString();
  const tx = db.transaction(["incidents", "telemetry", "metrics", "investigations"], "readwrite");
  const expired = <T>(items: T[], at: (item: T) => string, max: number) =>
    items.filter((item, position) => at(item) < cutoff || position < items.length - max);

  const [incidents, events, metrics] = await Promise.all([
    tx.objectStore("incidents").index("createdAt").getAll(),
    tx.objectStore("telemetry").index("timestamp").getAll(),
    tx.objectStore("metrics").index("timestamp").getAll()
  ]);
  await Promise.all([
    ...expired(incidents, (incident) => incident.createdAt, MAX_INCIDENTS).flatMap((incident) => [
      tx.objectStore("incidents").delete(incident.id),
      tx.objectStore("investigations").delete(incident.id)
    ]),
    ...expired(events, (event) => event.timestamp, MAX_EVENTS).map((event) => tx.objectStore("telemetry").delete(event.id)),
    ...expired(metrics, (metric) => metric.timestamp, MAX_METRICS).map((metric) => tx.objectStore("metrics").delete(metric.id)),
    tx.done
  ]);
}

/** Test hook: drops the cached connection so a fresh database can be opened. */
export async function resetDatabaseForTests(): Promise<void> {
  const db = await connection;
  db?.close();
  connection = undefined;
}
