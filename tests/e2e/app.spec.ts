import { expect, test } from "@playwright/test";

test("navigates core incident workflow", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("IncidentIQ").first()).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Telemetry source" })).toHaveValue("hosted-replay");
  const openNavigation = page.getByRole("button", { name: "Open navigation" });
  if (await openNavigation.isVisible()) await openNavigation.click();
  await page.getByRole("link", { name: /Live Logs/i }).click();
  await expect(page.getByRole("heading", { name: /Live logs/i })).toBeVisible();
  if (await openNavigation.isVisible()) await openNavigation.click();
  await page.getByRole("link", { name: /Settings/i }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(page.getByText("Cloud consent")).toBeVisible();
});

test("remains usable at mobile viewport", async ({ page }) => {
  await page.goto("/incidents");
  await expect(page.getByText("IncidentIQ").first()).toBeVisible();
  await expect(page.locator("main")).toBeVisible();
});

test("renders every primary route without blank or dead surfaces", async ({ page }) => {
  const routes = [
    ["/", "Infrastructure, understood."],
    ["/monitoring", "Live monitoring"],
    ["/incidents", "Incidents"],
    ["/investigation", "AI investigation"],
    ["/service-map", "Service map"],
    ["/logs", "Live logs"],
    ["/reports", "Reports"],
    ["/analytics", "Analytics"],
    ["/settings", "Settings"]
  ] as const;
  for (const [route, heading] of routes) {
    await page.goto(route);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(page.locator("main")).not.toBeEmpty();
  }
});

test("hosted demo is usable by a first-time judge without local services", async ({ page }) => {
  const hostedUrl = process.env.HOSTED_DEMO_URL;
  test.skip(!hostedUrl, "Set HOSTED_DEMO_URL to validate the deployed judge experience.");
  await page.goto(hostedUrl!);
  await expect(page.getByRole("combobox", { name: "Telemetry source" })).toHaveValue("hosted-replay");
  await expect(page.getByText("Hosted demonstration")).toBeVisible();
  await expect(page.getByRole("button", { name: /Database outage/i })).toBeEnabled();
  await expect(page.getByRole("button", { name: /Payment latency/i })).toBeEnabled();
  await expect(page.getByRole("button", { name: /Dependency failure/i })).toBeEnabled();
  await expect(page.locator(".source-badge")).toHaveAttribute("title", /Local collector is not contacted/);
});

test("hydrates incidents, telemetry, metrics, and investigation results after reload", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    const request = indexedDB.open("incidentiq", 2);
    const db = await new Promise<IDBDatabase>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const tx = db.transaction(["incidents", "telemetry", "metrics", "investigations"], "readwrite");
    const event = { id: "evt-hydration", timestamp: "2026-11-29T00:00:00.000Z", service: "payments", severity: "error", message: "Persisted timeout", eventType: "timeout", metadata: {} };
    const incident = { id: "inc-hydration", title: "Persisted payment incident", severity: "error", status: "identified", createdAt: "2026-11-29T00:00:00.000Z", affectedServices: ["payments"], eventIds: [event.id], evidence: [{ id: "evidence-hydration", eventId: event.id, summary: "Persisted evidence", deterministic: true }], hypotheses: [], source: "hosted-replay" };
    const metric = { id: "metric-hydration", incidentId: incident.id, stage: "log-analysis", source: "IN_CLOUD", model: "gemini-test", durationMs: 42, success: true, timestamp: "2026-11-29T00:00:01.000Z", redactedFieldCount: 1 };
    const result = { incidentId: incident.id, stages: [{ stage: "log-analysis", summary: "Persisted AI conclusion", evidenceIds: [event.id], actions: [], hypotheses: [], source: "IN_CLOUD" }], metrics: [metric], evidence: incident.evidence, completed: false };
    tx.objectStore("incidents").put(incident);
    tx.objectStore("telemetry").put(event);
    tx.objectStore("metrics").put(metric);
    tx.objectStore("investigations").put({ incidentId: incident.id, result, updatedAt: "2026-11-29T00:00:02.000Z" });
    await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
    db.close();
  });
  await page.reload();
  await page.goto("/incidents");
  await expect(page.getByText("Persisted payment incident")).toBeVisible();
  await page.goto("/investigation");
  await expect(page.getByText("Persisted AI conclusion")).toBeVisible();
  await expect(page.getByText(/gemini-test · success/)).toBeVisible();
});
