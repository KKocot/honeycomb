import { test, expect } from "@playwright/test";

test.describe("HiveProvider", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    const hooks_tab = page.getByRole("tab", { name: "Hooks" });
    await hooks_tab.click();
    await expect(hooks_tab).toHaveAttribute("aria-selected", "true");
  });

  test("page loads with title", async ({ page }) => {
    await expect(page).toHaveTitle("Honeycomb Solid Demo");
    await expect(page.getByRole("contentinfo")).toContainText(
      "Honeycomb Solid Demo",
    );
  });

  test("shows connection status section", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Connection Status" }),
    ).toBeVisible();
  });

  test("connects to Hive blockchain", async ({ page }) => {
    await expect(page.locator("[data-testid='hive-hook-status']")).toHaveText(
      "connected",
      { timeout: 15000 },
    );
  });

  test("displays current endpoint after connection", async ({ page }) => {
    await expect(page.locator("[data-testid='hive-hook-status']")).toHaveText(
      "connected",
      { timeout: 15000 },
    );
    await expect(page.locator("[data-testid='hive-hook-endpoint']")).toHaveText(
      /^https:\/\//,
    );
  });

  test("shows API Endpoints section", async ({ page }) => {
    await expect(page.locator("[data-testid='hive-hook-status']")).toHaveText(
      "connected",
      { timeout: 15000 },
    );
    await expect(
      page.getByRole("heading", { name: /All Endpoints \([1-9]\d*\)/ }),
    ).toBeVisible();
    await expect(
      page.locator("[data-testid='hive-hook-endpoint-url']").first(),
    ).toBeVisible();
  });

  test("shows green indicator when connected", async ({ page }) => {
    await expect(page.locator("[data-testid='hive-hook-status']")).toHaveText(
      "connected",
      { timeout: 15000 },
    );
    const status_dot = page.locator("[data-testid='hive-hook-status-dot']");
    await expect(status_dot).toBeVisible();
    await expect(status_dot).toHaveClass(/bg-green-500/);
  });

  // HiveProvider creates the chain only after client-side detection.
  test("shows client side detection", async ({ page }) => {
    await expect(
      page.getByRole("button", { name: "Fetch Global Properties" }),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      page.getByText("Waiting for chain connection..."),
    ).not.toBeVisible();
  });
});
