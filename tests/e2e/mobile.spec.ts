import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("mobile: navigation drawer, board, and task details work at phone width", async ({ page }) => {
  await login(page, "member");
  const nav = page.getByRole("complementary", { name: "Primary" });
  await expect(nav.getByRole("link", { name: "Calendar" })).not.toBeInViewport();
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(nav.getByRole("link", { name: "Programming" })).toBeInViewport();
  await nav.getByRole("link", { name: "Programming" }).click();
  await expect(page).toHaveURL(/\/subteams\/programming/);
  await expect(nav.getByRole("link", { name: "Calendar" })).not.toBeInViewport();
  await expect(page.locator("body")).toHaveJSProperty("scrollWidth", await page.evaluate(() => window.innerWidth));
  if (process.env.E2E_SCREENSHOTS) await page.screenshot({ path: `${process.env.E2E_SCREENSHOTS}/09-mobile-board.png` });

  for (const path of ["/", "/calendar", "/timeline", "/journal", "/projects"]) {
    await page.goto(path);
    // No page should scroll sideways; wide views (timeline) scroll inside their own container.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  }
  await page.goto("/calendar");
  if (process.env.E2E_SCREENSHOTS) await page.screenshot({ path: `${process.env.E2E_SCREENSHOTS}/10-mobile-calendar.png` });
});
