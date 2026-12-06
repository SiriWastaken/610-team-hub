import { expect, test } from "@playwright/test";
import { adminDb, login } from "./helpers";

test("mobile: navigation drawer, board, and task details work at phone width", async ({ page }) => {
  await login(page, "member");
  const nav = page.getByRole("navigation", { name: "Primary" });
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

test("mobile: a swipe scrolls the board, a press and hold drags a card", async ({ page, context }) => {
  await login(page, "exec");
  await page.goto("/subteams/programming");
  const cdp = await context.newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  const todo = page.getByRole("region", { name: "Not started" });
  const card = todo.locator("li[data-task-id]").first();
  const id = await card.getAttribute("data-task-id");
  const board = page.locator("[data-column]").first().locator("..");

  // Swipe: the board scrolls and the card stays put.
  let box = (await card.boundingBox())!;
  await touch("touchStart", box.x + 60, box.y + 12);
  for (let i = 1; i <= 8; i++) await touch("touchMove", box.x + 60 - i * 25, box.y + 12);
  await touch("touchEnd");
  await expect.poll(() => board.evaluate((el) => el.scrollLeft)).toBeGreaterThan(50);
  await expect(todo.locator(`li[data-task-id="${id}"]`)).toBeVisible();
  await board.evaluate((el) => (el.scrollLeft = 0));

  // Press and hold, then drag right: the board scrolls along and the card lands in In progress.
  box = (await card.boundingBox())!;
  await touch("touchStart", box.x + 60, box.y + 12);
  await page.waitForTimeout(350);
  for (let i = 1; i <= 20; i++) {
    await touch("touchMove", box.x + 60 + i * 13, box.y + 12);
    await page.waitForTimeout(30);
  }
  await touch("touchEnd");
  await expect(page.getByRole("region", { name: "In progress" }).locator(`li[data-task-id="${id}"]`)).toBeAttached();
  await expect.poll(async () => (await adminDb().doc(`tasks/${id}`).get()).get("status")).toBe("in_progress");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
