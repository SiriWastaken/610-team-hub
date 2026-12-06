import { expect, test, type Page } from "@playwright/test";
import { adminDb, login, loginAdmin, plusDays, today } from "./helpers";

// One season's worth of setup, done in order the way a mentor and executive would.
test.describe.configure({ mode: "serial" });

const shot = async (page: Page, name: string) => {
  if (process.env.E2E_SCREENSHOTS) await page.screenshot({ path: `${process.env.E2E_SCREENSHOTS}/${name}.png`, fullPage: true });
};

test("empty workspace shows a designed empty state", async ({ page }) => {
  await loginAdmin(page);
  await expect(page.getByText("Team Hub is ready for the season")).toBeVisible();
  await shot(page, "01-empty-overview");
});

test("mentor creates subteams", async ({ page }) => {
  await loginAdmin(page);
  await page.goto("/admin");
  for (const [name, color] of [["Programming", "blue"], ["Mechanical", "green"]]) {
    await page.getByRole("button", { name: "New subteam" }).click();
    await page.getByLabel("Name").fill(name);
    await page.getByRole("dialog").getByTitle(color, { exact: true }).click();
    await page.getByRole("button", { name: "Create subteam" }).click();
    await expect(page.getByText(`Created ${name}`)).toBeVisible();
  }
  await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Programming" })).toBeVisible();
  await expect(page.getByText("Created subteam \"Programming\"")).toBeVisible(); // audit log
  await shot(page, "02-admin");
});

test("executive creates a project and tasks, edits, completes, and the views agree", async ({ page }) => {
  await login(page, "exec");
  await page.goto("/projects");
  await page.getByRole("button", { name: "New project" }).click();
  await page.getByLabel("Name").fill("Swerve drivetrain");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByText("Project created")).toBeVisible();

  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Programming" }).click();
  await expect(page.getByRole("region", { name: "Not started" })).toBeVisible();

  // N opens the inline composer at the top of Not started; Escape closes it.
  await page.keyboard.press("n");
  await expect(page.getByLabel("New task title")).toBeFocused();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "New task" }).click();
  await page.getByLabel("Title").fill("Tune swerve module PID");
  await page.getByRole("dialog").getByLabel("Description").fill("Use the characterization data from the practice field.");
  await page.getByRole("dialog").getByText("More options").click();
  await page.getByRole("dialog").getByLabel("Priority").selectOption("high");
  await page.getByRole("dialog").getByLabel("Start date").fill(today());
  await page.getByRole("dialog").getByLabel("Due date").fill(plusDays(today(), 5));
  await page.getByRole("dialog").getByLabel("Project").selectOption({ label: "Swerve drivetrain" });
  await page.getByRole("button", { name: "Create task" }).click();
  await expect(page.getByText("Task created")).toBeVisible();

  await page.getByRole("button", { name: "New task" }).click();
  await page.getByLabel("Title").fill("Write auto routines");
  await page.getByRole("dialog").getByText("More options").click();
  await page.getByRole("dialog").getByLabel("Start date").fill(plusDays(today(), 6));
  await page.getByRole("dialog").getByLabel("Due date").fill(plusDays(today(), 12));
  await page.getByRole("dialog").getByLabel("Project").selectOption({ label: "Swerve drivetrain" });
  await page.getByPlaceholder("Search tasks to add a dependency").fill("Tune");
  await page.getByRole("dialog").getByRole("button", { name: /Tune swerve module PID/ }).click();
  await page.getByRole("button", { name: "Create task" }).click();
  await expect(page.getByText("Task created")).toBeVisible();

  // Validation feedback comes from the server.
  await page.getByRole("button", { name: "New task" }).click();
  await page.getByRole("dialog").getByText("More options").click();
  await page.getByRole("dialog").getByLabel("Start date").fill(plusDays(today(), 3));
  await page.getByRole("dialog").getByLabel("Due date").fill(plusDays(today(), 1));
  await page.getByLabel("Title").fill("Backwards dates");
  await page.getByRole("button", { name: "Create task" }).click();
  await expect(page.getByText("Start date must be on or before the due date").first()).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  // Edit
  await page.getByRole("button", { name: "Write auto routines" }).click();
  await page.getByLabel("Title").fill("Write three-piece auto");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Task saved")).toBeVisible();
  await expect(page.getByRole("button", { name: "Write three-piece auto" })).toBeVisible();
  await shot(page, "03-board");

  // Home reflects real data
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Home" }).click();
  await expect(page.getByRole("region", { name: "Needs attention" }).or(page.locator("section", { hasText: "Needs attention" })).getByText("Tune swerve module PID")).toBeVisible();
  await expect(page.getByText("Swerve drivetrain").first()).toBeVisible();
  await shot(page, "04-overview");

  // Timeline draws both tasks and the dependency
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Timeline" }).click();
  const gantt = page.getByTestId("gantt");
  await expect(gantt.getByRole("button", { name: /Tune swerve module PID,/ })).toBeVisible();
  await expect(gantt.getByRole("button", { name: /Write three-piece auto,/ })).toBeVisible();
  await expect(gantt.locator("path[marker-end]")).toHaveCount(1);
  await shot(page, "05-timeline");

  // Calendar shows the task on its due date
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Calendar" }).click();
  const due = page.locator(`[data-date="${plusDays(today(), 5)}"]`);
  await expect(due.getByRole("button", { name: /Tune swerve module PID/ })).toBeVisible();

  // Kanban: quick add with a title and Enter, then drag a card to Completed.
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Programming" }).click();
  const todo = page.getByRole("region", { name: "Not started" });
  await todo.getByRole("button", { name: "Add task", exact: true }).click();
  await page.keyboard.type("Order spare swerve modules");
  await page.keyboard.press("Enter");
  // The composer stays open below the new card for the next one.
  await page.keyboard.type("Order spare bevel gears");
  await page.keyboard.press("Enter");
  await expect(todo.getByRole("button", { name: /Order spare bevel gears/ })).toBeVisible();
  await page.keyboard.press("Escape");
  const titles = () => todo.locator("li[data-task-id]").evaluateAll((els) => els.map((e) => e.textContent ?? ""));
  await expect.poll(async () => (await titles()).findIndex((t) => t.startsWith("Order spare bevel"))).toBeGreaterThan(
    (await titles()).findIndex((t) => t.startsWith("Order spare swerve")),
  );

  // Checking a card off moves it to Completed.
  const bevel = todo.locator("li", { hasText: "Order spare bevel gears" });
  await bevel.hover();
  await bevel.getByRole("checkbox").click();
  await expect(page.getByRole("region", { name: "Completed" }).getByRole("button", { name: /Order spare bevel gears/ })).toBeVisible();
  const done = page.getByRole("region", { name: "Completed" });
  await todo.getByRole("button", { name: /Tune swerve module PID/ }).dragTo(done);
  await expect(done.getByRole("button", { name: /Tune swerve module PID/ })).toBeVisible();
  // The move is saved, not just shown.
  await expect
    .poll(async () => (await adminDb().collection("tasks").where("title", "==", "Tune swerve module PID").get()).docs[0]?.get("status"))
    .toBe("completed");

  // List view still exists and remembers the choice.
  await page.getByRole("button", { name: "List" }).click();
  await expect(page.getByLabel("Status of Write three-piece auto")).toBeVisible();
  await page.getByRole("button", { name: "Board" }).click();
});

test("calendar events can be added and appear on overview", async ({ page }) => {
  await login(page, "exec");
  await page.goto("/calendar");
  await page.getByRole("button", { name: "New event" }).click();
  await page.getByLabel("Title").fill("Week 1 District Event");
  await page.getByRole("dialog").getByLabel("Type").selectOption("competition");
  await page.getByRole("dialog").getByLabel("Starts").fill(plusDays(today(), 2));
  await page.getByRole("dialog").getByLabel("Ends").fill(plusDays(today(), 3));
  await page.getByRole("button", { name: "Add event" }).click();
  await expect(page.getByText("Event added")).toBeVisible();
  await expect(page.locator(`[data-date="${plusDays(today(), 3)}"]`).getByRole("button", { name: /Week 1 District Event/ })).toBeVisible();
  await shot(page, "06-calendar");
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Calendar" }).click();
  await page.getByRole("link", { name: "Week" }).click();
  await expect(page.getByRole("button", { name: /Week 1 District Event/ }).first()).toBeVisible();
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Home" }).click();
  await expect(page.getByRole("link", { name: /Week 1 District Event/ })).toBeVisible();
});

test("journal autosaves and persists across reloads", async ({ page }) => {
  await login(page, "exec");
  await page.goto("/journal");
  await expect(page.getByText("No journal entries yet")).toBeVisible();
  await page.getByRole("button", { name: "New entry" }).first().click();
  await expect(page).toHaveURL(/\/journal\/.+/);
  await page.getByLabel("Title").fill("Build session notes");
  await page.getByLabel("Entry", { exact: true }).fill("Swerve modules aligned.\nNext: tune PID on carpet.");
  await expect(page.getByTestId("save-state")).toContainText("Saved", { timeout: 10_000 });
  await page.reload();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Build session notes");
  await expect(page.getByLabel("Entry", { exact: true })).toHaveValue("Swerve modules aligned.\nNext: tune PID on carpet.");
  await expect(page.getByRole("navigation", { name: "Journal entries" }).getByText("Build session notes")).toBeVisible();
  await shot(page, "07-journal");
});

test("Discord share builds a summary and the copy fallback works", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await login(page, "exec");
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Programming" }).click();
  await page.getByRole("button", { name: "Share" }).click();
  const preview = page.getByLabel("Summary preview");
  await expect(preview).toHaveValue(/\*\*Programming: outstanding tasks\*\*/);
  await expect(preview).toHaveValue(/Write three-piece auto/);
  await expect(preview).not.toHaveValue(/Tune swerve module PID/); // completed tasks are left out
  await expect(page.getByText("Discord sending is not configured")).toBeVisible();
  await page.getByRole("button", { name: "Copy" }).click();
  await expect(page.getByText("Summary copied")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("Write three-piece auto");
  await shot(page, "08-discord");
});

test("members can view everything but change nothing", async ({ page }) => {
  await login(page, "member");
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Programming" }).click();
  await expect(page.getByRole("button", { name: "Write three-piece auto" })).toBeVisible();
  await expect(page.getByRole("button", { name: "New task" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Share" })).toHaveCount(0);
  await expect(page.getByLabel("Status of Write three-piece auto")).toHaveCount(0);
  await page.getByRole("button", { name: "Write three-piece auto" }).click();
  await expect(page.getByText("Only executives and mentors can edit tasks.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("c");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.goto("/journal");
  await expect(page.getByRole("heading", { name: "Build session notes" })).toBeVisible();
  await expect(page.getByRole("button", { name: "New entry" })).toHaveCount(0);
  await page.goto("/calendar");
  await expect(page.getByRole("button", { name: "New event" })).toHaveCount(0);
  await page.goto("/projects");
  await expect(page.getByRole("button", { name: "New project" })).toHaveCount(0);
});

test("changes appear on other people's open pages without a refresh", async ({ page, browser }) => {
  await login(page, "member");
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Programming" }).click();
  await expect(page.getByRole("button", { name: "Write three-piece auto" })).toBeVisible();

  const exec = await browser.newPage();
  await login(exec, "exec");
  await exec.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Programming" }).click();
  await exec.getByRole("button", { name: "New task" }).click();
  await exec.getByRole("dialog").getByLabel("Title").fill("Tune shooter feedforward");
  await exec.getByRole("dialog").getByRole("button", { name: "Create task" }).click();
  await expect(exec.getByRole("button", { name: "Tune shooter feedforward" })).toBeVisible();
  await exec.close();

  await expect(page.getByRole("button", { name: "Tune shooter feedforward" })).toBeVisible({ timeout: 10_000 });
});

test("executives cannot use mentor-only admin", async ({ page }) => {
  await login(page, "exec");
  await expect(page.getByRole("link", { name: "Admin" })).toHaveCount(0);
  await page.goto("/admin");
  await expect(page.getByText("This page does not exist or you do not have access to it.")).toBeVisible();
});

test("mentor promotes a member, and deleting a subteam needs its exact name", async ({ page }) => {
  await loginAdmin(page);
  await page.goto("/admin");
  await page.getByLabel("Role for member").selectOption("executive");
  await expect(page.getByText("member is now Executive")).toBeVisible();
  await page.getByLabel("Role for member").selectOption("member");
  await expect(page.getByText("member is now Member")).toBeVisible();

  await page.getByRole("button", { name: "Delete Mechanical" }).click();
  const confirm = page.getByRole("button", { name: "Delete subteam" });
  await expect(confirm).toBeDisabled();
  await page.getByLabel('Type "Mechanical" to confirm').fill("mechanical");
  await expect(confirm).toBeDisabled();
  await page.getByLabel('Type "Mechanical" to confirm').fill("Mechanical");
  await confirm.click();
  await expect(page.getByText("Deleted Mechanical")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Mechanical" })).toHaveCount(0);
});

test("executive deletes a task", async ({ page }) => {
  await login(page, "exec");
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Programming" }).click();
  await page.getByRole("button", { name: "Write three-piece auto" }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("Task deleted")).toBeVisible();
  await expect(page.getByRole("button", { name: "Write three-piece auto" })).toHaveCount(0);
});

test("command palette navigates", async ({ page }) => {
  await login(page, "member");
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByLabel("Search pages and subteams").fill("time");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/timeline/);
});
