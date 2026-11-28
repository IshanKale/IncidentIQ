import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

/** Uses the sidebar, opening it first on narrow viewports, so in-memory state survives navigation. */
async function goTo(page: Page, label: RegExp) {
  const menu = page.getByRole("button", { name: "Open navigation" });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("link", { name: label }).click();
}

async function downloadText(page: Page, trigger: () => Promise<void>): Promise<string> {
  const [download] = await Promise.all([page.waitForEvent("download"), trigger()]);
  const path = await download.path();
  return readFile(path, "utf8");
}

test("investigates, links evidence, recovers, and exports a replay incident", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Database outage/ }).click();
  await page.getByRole("link", { name: "Open investigation" }).click();

  await expect(page.getByRole("heading", { name: "Probable failure origin" })).toBeVisible();
  await expect(page.locator(".root-cause > strong")).toHaveText("database");

  await page.locator(".evidence-row").first().click();
  await expect(page).toHaveURL(/\/logs\?event=/u);
  await expect(page.locator(".log-row-wrap.focused")).toBeVisible();
  await expect(page.locator(".log-row-wrap.focused .log-detail")).toBeVisible();

  await page.goBack();
  await page.getByLabel("I approve this sandbox action").check();
  await page.getByRole("button", { name: "Approve and execute" }).click();
  await expect(page.getByText("Recovery verified")).toBeVisible();

  await goTo(page, /Reports/);
  const markdown = await downloadText(page, () => page.getByRole("button", { name: "Markdown" }).first().click());
  expect(markdown).toContain("## Timeline");
  expect(markdown).toContain("- Status: resolved");
  expect(markdown).toMatch(/\*\*database\*\*/u);
});

test("exports sanitized logs without the synthetic secret", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Payment latency/ }).click();
  await goTo(page, /Live Logs/);
  await expect(page.getByText(/demo-token-not-real/u).first()).toBeVisible();

  const ndjson = await downloadText(page, () => page.getByRole("button", { name: "Download sanitized" }).click());
  expect(ndjson).not.toContain("demo-token-not-real");
  expect(ndjson).toContain("[REDACTED_TOKEN_");
  for (const line of ndjson.split("\n")) expect(() => JSON.parse(line)).not.toThrow();
});

test("pauses the log stream", async ({ page }) => {
  await page.goto("/logs");
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByText(/paused, 0 new/u)).toBeVisible();
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(page.getByText(/paused/u)).toHaveCount(0);
});
