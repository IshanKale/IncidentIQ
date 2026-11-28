import { collectorSnapshotSchema, type CollectorSnapshot, type RecoveryAction } from "@incidentiq/contracts";

const TIMEOUT_MS = 5_000;

export async function fetchCollectorSnapshot(baseUrl: string, token: string, signal?: AbortSignal): Promise<CollectorSnapshot> {
  const response = await fetch(collectorEndpoint(baseUrl, "/v1/snapshot"), {
    headers: { "x-incidentiq-token": token },
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(await errorMessage(response));
  const parsed = collectorSnapshotSchema.safeParse(await response.json());
  if (!parsed.success) throw new Error("Collector returned an invalid snapshot");
  return parsed.data;
}

export async function executeCollectorRecovery(
  baseUrl: string,
  token: string,
  action: Pick<RecoveryAction, "incidentId" | "type" | "target">
): Promise<void> {
  const response = await fetch(collectorEndpoint(baseUrl, "/v1/recovery"), {
    method: "POST",
    headers: { "content-type": "application/json", "x-incidentiq-token": token },
    body: JSON.stringify({ ...action, approved: true }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(`Recovery rejected: ${await errorMessage(response)}`);
}

export function collectorEndpoint(baseUrl: string, path: string): string {
  const url = new URL(baseUrl);
  if (!/^https?:$/u.test(url.protocol)) throw new Error("Collector URL must use HTTP or HTTPS");
  return `${url.toString().replace(/\/$/u, "")}${path}`;
}

/** Prefers the collector's JSON `error` text over a bare status code. */
async function errorMessage(response: Response): Promise<string> {
  if (response.status === 401) return "Collector token rejected";
  const body: unknown = await response.json().catch(() => null);
  const detail = body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : undefined;
  return detail ? `${detail} (HTTP ${response.status})` : `Collector returned HTTP ${response.status}`;
}
