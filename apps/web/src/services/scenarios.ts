import { COLLECTOR_TOKEN } from "../config/collector";

export const SANDBOX_SCENARIOS = [
  { id: "database-outage", label: "Database outage", detail: "PostgreSQL refuses connections" },
  { id: "payment-latency", label: "Payment latency", detail: "Payments exceed the order deadline" },
  { id: "payment-config", label: "Payment configuration", detail: "Provider rejects a bad API key" },
  { id: "dependency-failure", label: "Dependency failure", detail: "Inventory loses its database route" }
] as const;

export type SandboxScenario = (typeof SANDBOX_SCENARIOS)[number]["id"];

/**
 * Asks the collector to inject a sandbox failure through the constrained
 * scenario controller. Collectors without `/v1/scenarios` answer 404, which is
 * reported as missing support rather than a generic failure.
 */
export async function injectScenario(baseUrl: string, scenario: SandboxScenario): Promise<void> {
  const url = `${new URL(baseUrl).toString().replace(/\/$/u, "")}/v1/scenarios`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-incidentiq-token": COLLECTOR_TOKEN },
    body: JSON.stringify({ scenario }),
    signal: AbortSignal.timeout(5_000)
  });
  if (response.ok) return;
  if (response.status === 404) throw new Error("This collector does not expose scenario control. Inject with demo/scenarios instead.");
  const body: unknown = await response.json().catch(() => null);
  const detail = body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : `HTTP ${response.status}`;
  throw new Error(`Injection failed: ${detail}`);
}
