import { DeterministicPrivacyFirewall } from "@incidentiq/privacy";
import type { TelemetryEvent } from "@incidentiq/contracts";

/**
 * Redacts every string inside a value. Sanitizing serialized JSON instead
 * could let a secret pattern consume a closing quote and corrupt the output.
 * One firewall per export keeps placeholders consistent across the file.
 */
export function deepSanitize<T>(value: T, firewall = new DeterministicPrivacyFirewall()): T {
  const visit = (item: unknown): unknown => {
    if (typeof item === "string") return firewall.sanitize(item).sanitized;
    if (Array.isArray(item)) return item.map(visit);
    if (item && typeof item === "object") return Object.fromEntries(Object.entries(item).map(([key, entry]) => [key, visit(entry)]));
    return item;
  };
  return visit(value) as T;
}

export function eventsToNdjson(events: readonly TelemetryEvent[]): string {
  const firewall = new DeterministicPrivacyFirewall();
  return events.map((event) => JSON.stringify(deepSanitize(event, firewall))).join("\n");
}

export function downloadFile(name: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // Revoking in the same task can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
