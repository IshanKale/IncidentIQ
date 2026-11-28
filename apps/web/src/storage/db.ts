import { openDB, type DBSchema } from "idb";
import type { Incident, InferenceMetric, TelemetryEvent } from "@incidentiq/contracts";
import type { AppSettings } from "../types";

interface IncidentIQDB extends DBSchema {
  incidents: { key: string; value: Incident };
  telemetry: { key: string; value: TelemetryEvent; indexes: { timestamp: string } };
  metrics: { key: string; value: InferenceMetric };
  settings: { key: string; value: AppSettings };
}

const database = () => openDB<IncidentIQDB>("incidentiq", 1, {
  upgrade(db) {
    db.createObjectStore("incidents", { keyPath: "id" });
    const telemetry = db.createObjectStore("telemetry", { keyPath: "id" });
    telemetry.createIndex("timestamp", "timestamp");
    db.createObjectStore("metrics", { keyPath: "id" });
    db.createObjectStore("settings");
  }
});

export async function persistIncident(incident: Incident, events: TelemetryEvent[]) {
  const db = await database();
  const tx = db.transaction(["incidents", "telemetry"], "readwrite");
  await tx.objectStore("incidents").put(incident);
  for (const event of events.slice(-2_000)) await tx.objectStore("telemetry").put(event);
  await tx.done;
}

export async function persistSettings(settings: AppSettings) {
  return (await database()).put("settings", settings, "current");
}

export async function loadSettings(): Promise<AppSettings | undefined> {
  return (await database()).get("settings", "current");
}

export async function clearLocalData() {
  const db = await database();
  const tx = db.transaction(["incidents", "telemetry", "metrics"], "readwrite");
  await Promise.all([tx.objectStore("incidents").clear(), tx.objectStore("telemetry").clear(), tx.objectStore("metrics").clear()]);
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
