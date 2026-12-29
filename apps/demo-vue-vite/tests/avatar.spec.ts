import { test, expect } from "@playwright/test";

test.describe("Avatar", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await expect(
      page.locator("[data-testid='hive-connection-status']").first(),
    ).toHaveText("connected", { timeout: 15000 });

    const avatar_tab = page.locator('button[role="tab"]', {
      hasText: "Avatar",
    });
    await avatar_tab.click();
    await expect(avatar_tab).toHaveAttribute("aria-selected", "true");
  });

  test("renders Avatar Sizes section", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Sizes", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("All available avatar sizes from xs to xl."),
    ).toBeVisible();
  });

  test("shows all 5 avatar sizes", async ({ page }) => {
    const sizes_section = page.locator("section").filter({
      has: page.getByRole("heading", { name: "Sizes", exact: true }),
    });
    const sizes = ["xs", "sm", "md", "lg", "xl"];
    for (const size of sizes) {
      await expect(
        sizes_section.getByText(size, { exact: true }),
      ).toBeVisible();
    }
  });

  test("renders With Border section", async ({ page }) => {
    await expect(page.getByText("With Border")).toBeVisible();
    const section = page.locator("section").filter({ hasText: "With Border" });
    const avatars = section.locator("img");
    await expect(avatars).toHaveCount(2);
  });

  test("renders Fallback section with initials", async ({ page }) => {
    const heading = page.getByRole("heading", { name: "Fallback Initials" });
    await expect(heading).toBeVisible();
    const fallback_section = page.locator("section").filter({ has: heading });
    const fallbacks = fallback_section.locator("div.rounded-full");
    await expect(fallbacks).toHaveText(["TH", "TH", "TH", "TH", "TH"]);
    await expect(fallbacks.first()).toBeVisible();
  });

  test("renders Overlapping Stack section with multiple users", async ({
    page,
  }) => {
    const heading = page.getByRole("heading", { name: "Overlapping Stack" });
    await expect(heading).toBeVisible();
    const stack_section = page.locator("section").filter({ has: heading });
    for (const user of ["@blocktrades", "@barddev", "@arcange"]) {
      await expect(
        stack_section.getByRole("img", { name: user }),
      ).toBeVisible();
    }
  });

  test("avatar images have proper alt text", async ({ page }) => {
    const avatar = page.locator('img[alt="@blocktrades"]').first();
    await expect(avatar).toBeVisible();
  });

  test("avatar images have proper src", async ({ page }) => {
    const avatar = page.locator('img[alt="@blocktrades"]').first();
    await expect(avatar).toHaveAttribute(
      "src",
      "https://images.hive.blog/u/blocktrades/avatar",
    );
  });
});
