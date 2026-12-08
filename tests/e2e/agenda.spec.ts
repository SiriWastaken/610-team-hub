import { expect, test, type Page } from "@playwright/test";
import { login, plusDays, today } from "./helpers";

// The calendar's Day view: robots, agenda entries, conflicts, drafts and publishing.
test.describe.configure({ mode: "serial" });

const DAY = plusDays(today(), 3);
const dayUrl = `/calendar?view=day&date=${DAY}`;

const shot = async (page: Page, name: string) => {
  if (process.env.E2E_SCREENSHOTS) await page.screenshot({ path: `${process.env.E2E_SCREENSHOTS}/${name}.png` });
};

async function addEntry(page: Page, title: string, start: string, end: string, robot: string) {
  await page.getByRole("button", { name: "Add entry" }).click();
  const dialog = page.getByRole("dialog", { name: "New agenda entry" });
  await dialog.getByLabel("Title").fill(title);
  await dialog.getByLabel("Starts").fill(start);
  await dialog.getByLabel("Ends").fill(end);
  await dialog.getByRole("button", { name: new RegExp(`^${robot}`) }).click();
  return dialog;
}

test("executive adds robots and builds a day's agenda without double-booking a robot", async ({ page }) => {
  await login(page, "exec");
  await page.goto(dayUrl);
  await expect(page.getByText("Drag on the timeline to add an entry")).toBeVisible();

  await page.getByRole("button", { name: "Manage robots" }).click();
  const robots = page.getByRole("dialog", { name: "Robots" });
  for (const name of ["Alpha", "Beta"]) {
    await robots.getByLabel("New robot name").fill(name);
    await robots.getByRole("button", { name: "Add", exact: true }).click();
    await expect(robots.getByLabel(`Name of ${name}`)).toBeVisible();
  }
  await robots.getByRole("button", { name: "Close" }).click();

  let dialog = await addEntry(page, "Drive practice", "15:00", "17:00", "Alpha");
  await dialog.getByRole("button", { name: "Add entry" }).click();
  await expect(page.getByRole("button", { name: "Drive practice, 3 to 5 PM" })).toBeVisible();
  await expect(page.getByText("Draft", { exact: true })).toBeVisible();

  // Alpha is taken from 3 to 5: the form warns, and the server refuses.
  dialog = await addEntry(page, "Auto tuning", "16:00", "18:00", "Alpha");
  await expect(dialog.getByText('Alpha is booked 3 to 5 PM for "Drive practice"')).toBeVisible();
  await shot(page, "agenda-01-conflict-warning");
  await dialog.getByRole("button", { name: "Add entry" }).click();
  await expect(page.getByText('Alpha is already booked 3 to 5 PM for "Drive practice"')).toBeVisible();
  await dialog.getByRole("button", { name: /^Alpha/ }).click();
  await dialog.getByRole("button", { name: /^Beta/ }).click();
  await dialog.getByRole("button", { name: "Add entry" }).click();
  await expect(page.getByRole("button", { name: "Auto tuning, 4 to 6 PM" })).toBeVisible();
  await shot(page, "agenda-02-day");
});

test("dragging on empty time starts an entry at that time, and dragging an entry moves it", async ({ page }) => {
  await login(page, "exec");
  await page.goto(dayUrl);
  const entry = page.getByRole("button", { name: "Drive practice, 3 to 5 PM" });
  // The day opens scrolled to an hour before its first entry.
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  const box = (await entry.boundingBox())!;
  const hour = 56;
  // The whole day is there, midnight to midnight.
  await expect(page.getByText("12 AM", { exact: true })).toBeAttached();
  await expect(page.getByText("11 PM", { exact: true })).toBeAttached();
  // Empty time at 6 to 7 PM: three hours below the 3 PM entry, in the left edge of the column.
  const x = box.x + 6;
  await page.mouse.move(x, box.y + 3 * hour + 2);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(x, box.y + 3 * hour + 2 + (hour * i) / 8);
  await page.mouse.up();
  const dialog = page.getByRole("dialog", { name: "New agenda entry" });
  await expect(dialog.getByLabel("Starts")).toHaveValue("18:00");
  await expect(dialog.getByLabel("Ends")).toHaveValue("19:00");
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // Drag Drive practice down an hour: 4 to 6 PM, still on Alpha, which is free then.
  await page.mouse.move(box.x + box.width / 2, box.y + 10);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + box.width / 2, box.y + 10 + (hour * i) / 8);
  const saved = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/calendar"));
  await page.mouse.up();
  await expect(page.getByRole("button", { name: "Drive practice, 4 to 6 PM" })).toBeVisible();
  await saved;
  await page.reload();
  await expect(page.getByRole("button", { name: "Drive practice, 4 to 6 PM" })).toBeVisible();
});

test("members see a day only once it is published, and can open entries", async ({ browser }) => {
  const member = await browser.newPage();
  await login(member, "member");
  await member.goto(dayUrl);
  await expect(member.getByText("No agenda has been published for this day.")).toBeVisible();
  await expect(member.getByRole("button", { name: /Drive practice/ })).toHaveCount(0);

  const exec = await browser.newPage();
  await login(exec, "exec");
  await exec.goto(dayUrl);
  await expect.poll(() => exec.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await exec.getByRole("button", { name: "Publish" }).click();
  await expect(exec.getByText("Published", { exact: true })).toBeVisible();

  // The member's open page updates on its own.
  await expect(member.getByRole("button", { name: "Drive practice, 4 to 6 PM" })).toBeVisible();
  await member.getByRole("button", { name: "Drive practice, 4 to 6 PM" }).click();
  const details = member.getByRole("dialog", { name: "Agenda entry" });
  await expect(details.getByText("Alpha")).toBeVisible();
  await expect(member.getByRole("button", { name: "Add entry" })).toHaveCount(0);
  await shot(member, "agenda-03-member");
  await details.getByRole("button", { name: "Close" }).click();

  // The month shows the day's agenda and opens it.
  await member.goto(`/calendar?date=${DAY}`);
  await member.getByRole("link", { name: "2 on agenda" }).click();
  await expect(member).toHaveURL(new RegExp(`view=day&date=${DAY}`));
  await member.close();
  await exec.close();
});
