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
