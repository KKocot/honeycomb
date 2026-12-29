import { test, expect } from "@playwright/test";

test.describe("Honeycomb Svelte Astro Demo", () => {
  test("page loads with header", async ({ page }) => {
    await page.goto("/demo/svelte-astro/");
    const header = page.getByRole("banner");
    await expect(header).toBeVisible();
    await expect(header.getByText("Honeycomb", { exact: true })).toBeVisible();
    await expect(
      header.getByText("Svelte + Astro", { exact: true }),
    ).toBeVisible();
  });

  test("shows API Tracker tab by default", async ({ page }) => {
    await page.goto("/demo/svelte-astro/");
    await expect(
      page.getByRole("tab", { name: "API Tracker", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(
      page.getByRole("tabpanel", { name: "API Tracker", exact: true }),
    ).toBeVisible();
  });

  test("renders all tab buttons", async ({ page }) => {
    await page.goto("/demo/svelte-astro/");
    const tab_labels = [
      "API Tracker",
      "Hooks",
      "Avatar",
      "User Card",
      "Balance Card",
      "Manabar",
      "Post Card",
      "Post List",
      "Renderer",
    ];
    for (const label of tab_labels) {
      await expect(
        page.getByRole("tab", { name: label, exact: true }),
      ).toBeVisible();
    }
  });

  test("switches tabs on click", async ({ page }) => {
    await page.goto("/demo/svelte-astro/");
    await page.getByRole("tab", { name: "Avatar", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Sizes", exact: true }),
    ).toBeVisible();
  });

  test("provider connects to Hive blockchain", async ({ page }) => {
    await page.goto("/demo/svelte-astro/?tab=hooks");
    await expect(page.locator("[data-testid='hive-hook-status']")).toHaveText(
      "connected",
      { timeout: 15000 },
    );
  });

  test("shows footer", async ({ page }) => {
    await page.goto("/demo/svelte-astro/");
    await expect(
      page.getByText("Honeycomb Svelte Astro Demo - @hiveio/honeycomb-svelte"),
    ).toBeVisible();
  });
});
