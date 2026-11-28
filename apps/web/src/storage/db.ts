import { openDB, type DBSchema } from "idb";
import type { Incident, InferenceMetric, TelemetryEvent } from "@incidentiq/contracts";
import type { InvestigationResult } from "../inference/types";
import type { AppSettings, HydratedState, PendingInvestigation, PersistedInvestigation } from "../types";

interface IncidentIQDB extends DBSchema {
  incidents: { key: string; value: Incident };
  telemetry: { key: string; value: TelemetryEvent; indexes: { timestamp: string } };
  metrics: { key: string; value: InferenceMetric };
  settings: { key: string; value: AppSettings };
  investigations: { key: string; value: PersistedInvestigation };
  pending: { key: string; value: PendingInvestigation };
}

const MAX_INCIDENTS = 100;
const MAX_METRICS = 500;
const MAX_PENDING = 20;

const database = () => openDB<IncidentIQDB>("incidentiq", 2, {
  upgrade(db, oldVersion) {
    if (oldVersion < 1) {
      db.createObjectStore("incidents", { keyPath: "id" });
      const telemetry = db.createObjectStore("telemetry", { keyPath: "id" });
      telemetry.createIndex("timestamp", "timestamp");
      db.createObjectStore("metrics", { keyPath: "id" });
      db.createObjectStore("settings");
    }
    if (oldVersion < 2) {
      db.createObjectStore("investigations", { keyPath: "incidentId" });
      db.createObjectStore("pending");
    }
  }
});

export async function persistIncident(incident: Incident, events: TelemetryEvent[]) {
  const db = await database();
  const tx = db.transaction(["incidents", "telemetry"], "readwrite");
  await tx.objectStore("incidents").put(incident);
  for (const event of events.slice(-2_000)) await tx.objectStore("telemetry").put(event);
  const incidents = await tx.objectStore("incidents").getAll();
  for (const stale of incidents.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)).slice(0, -MAX_INCIDENTS)) {
    await tx.objectStore("incidents").delete(stale.id);
  }
  await tx.done;
}

export async function persistCollectorSnapshot(incidents: Incident[], events: TelemetryEvent[]) {
  const db = await database();
  const tx = db.transaction(["incidents", "telemetry"], "readwrite");
  for (const incident of incidents.slice(-MAX_INCIDENTS)) await tx.objectStore("incidents").put(incident);
  for (const event of events.slice(-2_000)) await tx.objectStore("telemetry").put(event);
  await tx.done;
}

export async function persistInvestigation(result: InvestigationResult) {
  const db = await database();
  const tx = db.transaction(["investigations", "metrics"], "readwrite");
  await tx.objectStore("investigations").put({ incidentId: result.incidentId, result, updatedAt: new Date().toISOString() });
  for (const metric of result.metrics) await tx.objectStore("metrics").put(metric);
  const metrics = await tx.objectStore("metrics").getAll();
  for (const stale of metrics.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)).slice(0, -MAX_METRICS)) {
    await tx.objectStore("metrics").delete(stale.id);
  }
  await tx.done;
}

export async function persistPendingInvestigation(item: PendingInvestigation) {
  const db = await database();
  const tx = db.transaction("pending", "readwrite");
  await tx.store.put(item, item.incident.id);
  const pending = await tx.store.getAll();
  for (const stale of pending.sort((a, b) => Date.parse(a.queuedAt) - Date.parse(b.queuedAt)).slice(0, -MAX_PENDING)) {
    await tx.store.delete(stale.incident.id);
  }
  await tx.done;
}

export async function removePendingInvestigation(incidentId: string) {
  return (await database()).delete("pending", incidentId);
}

export async function persistSettings(settings: AppSettings) {
  return (await database()).put("settings", settings, "current");
}

export async function loadLocalState(): Promise<HydratedState> {
  const db = await database();
  const [incidents, events, metrics, investigations, pending, settings] = await Promise.all([
    db.getAll("incidents"),
    db.getAllFromIndex("telemetry", "timestamp"),
    db.getAll("metrics"),
    db.getAll("investigations"),
    db.getAll("pending"),
    db.get("settings", "current")
  ]);
  return {
    incidents: incidents.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)).slice(-MAX_INCIDENTS),
    events: events.slice(-2_000),
    metrics: metrics.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)).slice(-MAX_METRICS),
    investigations: investigations.sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt)),
    pending: pending.sort((a, b) => Date.parse(a.queuedAt) - Date.parse(b.queuedAt)).slice(-MAX_PENDING),
    ...(settings ? { settings } : {})
  };
}

export async function clearLocalData() {
  const db = await database();
  const stores = ["incidents", "telemetry", "metrics", "investigations", "pending"] as const;
  const tx = db.transaction(stores, "readwrite");
  await Promise.all(stores.map((store) => tx.objectStore(store).clear()));
  await tx.done;
}

export async function enforceRetention(days: number, maxEvents = 2_000) {
  const db = await database();
  const events = await db.getAllFromIndex("telemetry", "timestamp");
  const cutoff = Date.now() - days * 86_400_000;
  const remove = events.filter((event, index) => Date.parse(event.timestamp) < cutoff || index < events.length - maxEvents);
  const tx = db.transaction("telemetry", "readwrite");
  for (const event of remove) await tx.store.delete(event.id);
  await tx.done;
}
