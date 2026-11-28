import { collectorSnapshotSchema, type CollectorSnapshot, type RecoveryAction } from "@incidentiq/contracts";
import { z } from "zod";

const TIMEOUT_MS = 5_000;

export async function fetchCollectorSnapshot(baseUrl: string, token: string, signal?: AbortSignal): Promise<CollectorSnapshot> {
  const response = await fetch(endpoint(baseUrl, "/v1/snapshot"), {
    headers: { "x-incidentiq-token": token },
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(response.status === 401 ? "Collector token rejected" : `Collector returned HTTP ${response.status}`);
  const parsed = collectorSnapshotSchema.safeParse(await response.json());
  if (!parsed.success) throw new Error("Collector returned an invalid snapshot");
  return parsed.data;
}

const recoveryResultSchema = z.object({
  result: z.enum(["succeeded", "failed", "pending"]),
  verification: z.object({
    status: z.enum(["passed", "failed", "pending"]),
    passedChecks: z.number().int().nonnegative(),
    requiredChecks: z.number().int().positive(),
    completedAt: z.string().datetime()
  })
});
export type RecoveryExecution = z.infer<typeof recoveryResultSchema>;

export async function executeCollectorRecovery(baseUrl: string, token: string, action: Pick<RecoveryAction, "incidentId" | "type" | "target">): Promise<RecoveryExecution> {
  const response = await fetch(endpoint(baseUrl, "/v1/recovery"), {
    method: "POST",
    headers: { "content-type": "application/json", "x-incidentiq-token": token },
    body: JSON.stringify({ ...action, approved: true }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(`Recovery rejected with HTTP ${response.status}`);
  const parsed = recoveryResultSchema.safeParse(await response.json());
  if (!parsed.success) throw new Error("Recovery returned an invalid verification result");
  return parsed.data;
}

function endpoint(baseUrl: string, path: string): string {
  const url = new URL(baseUrl);
  if (!/^https?:$/u.test(url.protocol)) throw new Error("Collector URL must use HTTP or HTTPS");
  return `${url.toString().replace(/\/$/u, "")}${path}`;
}
