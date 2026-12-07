import { expect, test, type Page } from "@playwright/test";
import { adminDb, login, loginAdmin, plusDays, pointerDrag, setDate, today } from "./helpers";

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
    await page.getByLabel("Name", { exact: true }).fill(name);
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
  await page.getByLabel("Name", { exact: true }).fill("Swerve drivetrain");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByText("Project created")).toBeVisible();

  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Programming" }).click();
  await expect(page.getByRole("region", { name: "Not started" })).toBeVisible();

  // N opens the inline composer at the top of Not started; Escape closes it.
  await page.keyboard.press("n");
  await expect(page.getByLabel("New task title")).toBeFocused();
  await page.keyboard.press("Escape");
  // "New task" asks only for a title, then opens the card. Every edit on the card saves on its own.
  const card = page.getByRole("dialog");
  const newTask = async (title: string) => {
    await page.getByRole("button", { name: "New task" }).click();
    await page.getByLabel("Task title").fill(title);
    await card.getByRole("button", { name: "Add task" }).click();
    await expect(card.getByLabel("Title", { exact: true })).toHaveValue(title);
  };
  const saved = (title: string) => async () => (await adminDb().collection("tasks").where("title", "==", title).get()).docs[0]?.data();

  await newTask("Tune swerve module PID");
  await card.getByRole("button", { name: "Add more detail" }).click();
  await card.getByLabel("Description").fill("Use the characterization data from the practice field.");
  await card.getByRole("button", { name: "Save" }).click();
  await card.getByLabel("Priority").selectOption("high");
  // An empty card shows only what is set; the bar under the title adds the rest.
  await expect(card.getByLabel("Due date")).toHaveCount(0);
  await card.getByRole("toolbar", { name: "Add to card" }).getByRole("button", { name: "Dates" }).click();
  await expect(card.getByLabel("Due date")).toBeFocused();
  await card.getByRole("toolbar", { name: "Add to card" }).getByRole("button", { name: "Project" }).click();
  await card.getByRole("toolbar", { name: "Add to card" }).getByRole("button", { name: "Members" }).click();
  await setDate(page, card.getByLabel("Start date"), today());
  await setDate(page, card.getByLabel("Due date"), plusDays(today(), 5));
  // Escape closes only the calendar, never the card under it.
  await card.getByLabel("Due date").click();
  await expect(page.getByRole("dialog", { name: "Calendar" }).getByRole("gridcell", { name: /, \d{4}$/ }).first()).toBeVisible();
  await shot(page, "02a-date-picker");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Calendar" })).toHaveCount(0);
  await expect(card.getByLabel("Title", { exact: true })).toBeVisible();
  await card.getByLabel("Project").selectOption({ label: "Swerve drivetrain" });
  await card.getByRole("menuitemcheckbox", { name: "exec" }).click();
  await card.getByRole("menuitemcheckbox", { name: "member" }).click();
  await card.getByRole("toolbar", { name: "Add to card" }).getByRole("button", { name: "Attachment" }).click();
  await card.getByLabel("Link", { exact: true }).fill("https://drive.google.com/file/d/abc123/view");
  await card.getByLabel("Link name").fill("Swerve characterization");
  await card.getByRole("button", { name: "Attach" }).click();
  await expect(card.getByRole("link", { name: "Swerve characterization" })).toBeVisible();
  await expect(card.getByText("Google Drive")).toBeVisible();
  await card.getByLabel("Write a comment").fill("Practice field is free Thursday.");
  await page.keyboard.press("Enter");
  await expect(card.getByText("Practice field is free Thursday.")).toBeVisible();
  await expect
    .poll(saved("Tune swerve module PID"))
    .toMatchObject({
      description: "Use the characterization data from the practice field.",
      priority: "high",
      dueDate: plusDays(today(), 5),
      assigneeIds: expect.arrayContaining([expect.any(String), expect.any(String)]),
      attachments: [expect.objectContaining({ kind: "drive", title: "Swerve characterization" })],
      commentCount: 1,
    });
  // Checklists: the first item is ready to type, Enter keeps going, ticks fill the bar.
  await card.getByRole("toolbar", { name: "Add to card" }).getByRole("button", { name: "Checklist" }).click();
  await expect(card.getByLabel("Add an item")).toBeFocused();
  await page.keyboard.type("Characterize modules");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Tune on carpet");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(card.getByLabel("Add an item")).toHaveCount(0);
  await card.getByRole("checkbox", { name: "Characterize modules" }).click();
  await expect(card.getByRole("progressbar", { name: "Checklist progress" })).toHaveAttribute("aria-valuenow", "50");
  await expect.poll(async () => (await saved("Tune swerve module PID")())?.checklists?.[0]?.items?.length).toBe(2);
  await shot(page, "02b-card");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /Tune swerve module PID/ }).getByLabel("Checklist: 1 of 2 done")).toBeVisible();

  await newTask("Write auto routines");
  await card.getByRole("toolbar", { name: "Add to card" }).getByRole("button", { name: "Dates" }).click();
  await card.getByRole("toolbar", { name: "Add to card" }).getByRole("button", { name: "Project" }).click();
  await setDate(page, card.getByLabel("Due date"), plusDays(today(), 12));
  await setDate(page, card.getByLabel("Start date"), plusDays(today(), 6));
  await card.getByLabel("Project").selectOption({ label: "Swerve drivetrain" });
  // Dependencies: the picker suggests tasks before anything is typed; typing narrows it and Enter adds.
  await card.getByRole("toolbar", { name: "Add to card" }).getByRole("button", { name: "Dependency" }).click();
  await expect(card.getByRole("listbox", { name: "Tasks" }).getByRole("option").first()).toBeVisible();
  await card.getByLabel("Find a task this depends on").fill("Tune");
  await page.keyboard.press("Enter");
  await expect(card.getByRole("button", { name: "Stop depending on Tune swerve module PID" })).toBeVisible();
  await card.getByRole("button", { name: "Done" }).click();
  // Dates save when focus leaves, so half-typed years never reach the server. A start after the due
  // date carries the due date along instead of failing; the same day for both is fine.
  await setDate(page, card.getByLabel("Start date"), plusDays(today(), 13));
  await expect(card.getByLabel("Due date")).toHaveAttribute("data-value", plusDays(today(), 13));
  await expect.poll(saved("Write auto routines")).toMatchObject({ startDate: plusDays(today(), 13), dueDate: plusDays(today(), 13) });
  await setDate(page, card.getByLabel("Start date"), plusDays(today(), 6));
  await expect(card.getByLabel("Start date")).toHaveAttribute("data-value", plusDays(today(), 6));
  await expect(card.getByLabel("Due date")).toHaveAttribute("data-value", plusDays(today(), 13));
  // Rename inline: Enter saves.
  await card.getByLabel("Title").fill("Write three-piece auto");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Write three-piece auto" })).toBeVisible();
  await expect.poll(saved("Write three-piece auto")).toMatchObject({ startDate: plusDays(today(), 6), dependsOn: [expect.any(String)] });
  await card.getByRole("button", { name: "Close" }).click();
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
  // The list beside the chart shows urgency, and its circle completes the task on its board.
  await expect(gantt.getByTitle("High priority")).toBeVisible();
  await gantt.getByRole("checkbox", { name: "Mark Write three-piece auto done" }).click();
  await expect.poll(async () => (await saved("Write three-piece auto")())?.status).toBe("completed");
  await gantt.getByRole("checkbox", { name: "Mark Write three-piece auto not done" }).click();
  await expect.poll(async () => (await saved("Write three-piece auto")())?.status).toBe("not_started");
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

  // Pointer drags: a card added a moment ago moves right away, and cards reorder within a column.
  await todo.getByRole("button", { name: "Add task", exact: true }).click();
  await page.keyboard.type("Rebuild the practice bumpers");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  const inProgress = page.getByRole("region", { name: "In progress" });
  const bumpers = todo.locator("li[data-task-id]", { hasText: "Rebuild the practice bumpers" });
  await pointerDrag(page, bumpers, inProgress.getByRole("heading"));
  await expect(inProgress.getByRole("button", { name: /Rebuild the practice bumpers/ })).toBeVisible();
  await expect
    .poll(async () => (await adminDb().collection("tasks").where("title", "==", "Rebuild the practice bumpers").get()).docs[0]?.get("status"))
    .toBe("in_progress");
  const order = () => todo.locator("li[data-task-id]").evaluateAll((els) => els.map((e) => e.getAttribute("data-task-id")));
  const [first, second] = await order();
  expect(second).toBeTruthy();
  await pointerDrag(page, todo.locator(`li[data-task-id="${second}"]`), todo.locator(`li[data-task-id="${first}"]`));
  await expect.poll(async () => (await order())[0]).toBe(second);
  // Nothing opened and nothing went missing.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const savedOrder = async (id: string | null) => (await adminDb().doc(`tasks/${id}`).get()).get("order") as number;
  await expect.poll(async () => (await savedOrder(second)) < (await savedOrder(first))).toBe(true);
  await page.reload();
  await expect.poll(async () => (await order())[0]).toBe(second);

  // List view still exists and remembers the choice.
  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(page.getByLabel("Status of Write three-piece auto")).toBeVisible();
  await page.getByRole("button", { name: "Board" }).click();
});

test("calendar events can be added and appear on overview", async ({ page }) => {
  await login(page, "exec");
  await page.goto("/calendar");
  await page.getByRole("button", { name: "New event" }).click();
  await page.getByLabel("Title").fill("Week 1 District Event");
  await page.getByRole("dialog").getByLabel("Type").selectOption("competition");
  await setDate(page, page.getByRole("dialog").getByLabel("Starts"), plusDays(today(), 2));
  await setDate(page, page.getByRole("dialog").getByLabel("Ends"), plusDays(today(), 3));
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

const journalBody = async () => (await adminDb().collection("journal").get()).docs[0]?.get("body");

test("journal autosaves and persists across reloads", async ({ page }) => {
  await login(page, "exec");
  await page.goto("/journal");
  await expect(page.getByText("No journal entries yet")).toBeVisible();
  await page.getByRole("button", { name: "New entry" }).first().click();
  await expect(page).toHaveURL(/\/journal\/.+/);
  // A new entry starts at the title; Enter moves into the page.
  await expect(page.getByLabel("Title", { exact: true })).toBeFocused();
  await page.keyboard.type("Build session notes");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Swerve modules aligned.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Next: tune PID on carpet.");
  await expect(page.getByTestId("save-state")).toContainText("Saved", { timeout: 10_000 });
  await expect.poll(journalBody).toBe("Swerve modules aligned.\n\nNext: tune PID on carpet.");
  await page.reload();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Build session notes");
  await expect(page.getByLabel("Entry", { exact: true }).getByRole("paragraph")).toHaveText(["Swerve modules aligned.", "Next: tune PID on carpet."]);
  await expect(page.getByRole("navigation", { name: "Journal entries" }).getByText("Build session notes")).toBeVisible();
  await shot(page, "07-journal");
});

test("two people writing in one journal entry both keep their words, live", async ({ page, browser }) => {
  await login(page, "exec");
  // The journal opens the latest entry with the caret already in the text: typing needs no click first.
  await page.goto("/journal");
  const entry = page.getByLabel("Entry", { exact: true });
  await expect(entry).toBeFocused();
  const mentor = await browser.newPage();
  await loginAdmin(mentor);
  await mentor.goto(page.url());
  const theirs = mentor.getByLabel("Entry", { exact: true });
  await expect(theirs).toContainText("Swerve modules aligned");

  // Both type at the same time, on different lines. "- " turns into a list as it is typed.
  await entry.getByText("Swerve modules aligned.").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" All four.");
  await theirs.getByText("Next: tune PID on carpet.").click();
  await mentor.keyboard.press("End");
  await mentor.keyboard.press("Enter");
  await mentor.keyboard.type("- Check the bumpers");
  for (const view of [entry, theirs]) {
    await expect(view).toContainText("Swerve modules aligned. All four.", { timeout: 10_000 });
    await expect(view.getByRole("listitem")).toHaveText("Check the bumpers", { timeout: 10_000 });
  }
  await expect.poll(journalBody, { timeout: 10_000 }).toBe("Swerve modules aligned. All four.\n\nNext: tune PID on carpet.\n\n- Check the bumpers");
  await expect(page.getByText(/last edited by/)).toBeVisible({ timeout: 10_000 });
  await mentor.close();
});

test("journal mentions link tasks and people, and notes turn into tasks", async ({ page, browser }) => {
  await login(page, "exec");
  await page.goto("/journal");
  const entry = page.getByLabel("Entry", { exact: true });
  await entry.getByText("Check the bumpers").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" before ");
  // @ finds existing tasks and people.
  await page.keyboard.type("@Tune swerve");
  await page.getByRole("listbox", { name: "Mention" }).getByRole("option", { name: /Tune swerve module PID/ }).click();
  await expect(entry.locator(".mention")).toHaveText("Tune swerve module PID");
  // A task that does not exist yet is created from the same menu and linked in place.
  await page.keyboard.type("and @Order bumper fabric");
  await page.getByRole("option", { name: 'Create task "Order bumper fabric"' }).click();
  const dialog = page.getByRole("dialog", { name: "New task" });
  await expect(dialog.getByLabel("Task title")).toHaveValue("Order bumper fabric");
  await dialog.getByRole("button", { name: "Add task" }).click();
  await expect(entry.locator(".mention").nth(1)).toHaveText("Order bumper fabric");
  await expect(page).toHaveURL(/\/journal\//);
  // Selected text becomes a task too.
  await entry.getByText("Next: tune PID on carpet.").click({ clickCount: 3 });
  await page.getByRole("button", { name: "Make task" }).click();
  await expect(dialog.getByLabel("Task title")).toHaveValue("Next: tune PID on carpet.");
  await dialog.getByRole("button", { name: "Add task" }).click();
  await expect(entry.locator(".mention")).toHaveCount(3);
  // The note keeps its words; the task is linked right after them.
  await expect.poll(journalBody, { timeout: 10_000 }).toMatch(/Next: tune PID on carpet\. \[@ id="task:[^"]+" label="Next: tune PID on carpet\."\]/);
  await shot(page, "06-journal-mentions");
  // Clicking a task mention opens the task.
  await entry.locator(".mention", { hasText: "Tune swerve module PID" }).click();
  await expect(page.getByRole("dialog").getByLabel("Title", { exact: true })).toHaveValue("Tune swerve module PID");
  await page.keyboard.press("Escape");

  // @ a person: they see it under Mentions, live, until they open the entry.
  const member = await browser.newPage();
  await login(member, "member");
  // Click at the start of the line, away from the mention chips, then go to its end.
  await entry.getByRole("listitem").click({ position: { x: 4, y: 8 } });
  await page.keyboard.press("End");
  await page.keyboard.type(" Ask @memb");
  await page.getByRole("listbox", { name: "Mention" }).getByRole("option", { name: /member/ }).first().click();
  await expect(page.getByTestId("save-state")).toContainText("Saved", { timeout: 10_000 });
  await member.getByRole("button", { name: "Notifications, 1 unread" }).click({ timeout: 10_000 });
  await member.getByRole("button", { name: /exec mentioned you in Build session notes/ }).click();
  await expect(member.getByRole("heading", { name: "Build session notes" })).toBeVisible();
  await expect(member.getByRole("button", { name: "Notifications", exact: true })).toBeVisible({ timeout: 10_000 });
  await member.close();
});

test("journal entries go in folders and can be kept to executives and mentors", async ({ page, browser }) => {
  await login(page, "exec");
  await page.goto("/journal");
  await page.getByLabel("Folder").fill("Build season");
  await page.getByLabel("Who can see this").selectOption({ label: "Executives and mentors" });
  // Executives cannot hide an entry from themselves.
  await expect(page.getByLabel("Who can see this").getByRole("option", { name: "Mentors only" })).toHaveCount(0);
  await expect(page.getByTestId("save-state")).toContainText("Saved", { timeout: 10_000 });
  const list = page.getByRole("navigation", { name: "Journal entries" });
  await expect(list.getByRole("button", { name: /^Build season/ })).toBeVisible();
  await expect(list.getByRole("img", { name: "Executives and mentors" })).toBeVisible();

  const member = await browser.newPage();
  await login(member, "member");
  await member.goto("/journal");
  await expect(member.getByText("No journal entries yet")).toBeVisible();
  await member.goto(page.url());
  await expect(member.getByText("Build session notes")).toHaveCount(0);
  // Shared with everyone again, it is back for them.
  await page.getByLabel("Who can see this").selectOption({ label: "Everyone" });
  await expect(page.getByTestId("save-state")).toContainText("Saved", { timeout: 10_000 });
  await member.goto("/journal");
  await expect(member.getByRole("heading", { name: "Build session notes" })).toBeVisible();
  await member.close();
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

test("members add tasks and join them, and change nothing else", async ({ page }) => {
  await login(page, "member");
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Programming" }).click();
  await expect(page.getByRole("button", { name: "Write three-piece auto" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Share" })).toHaveCount(0);
  await expect(page.getByLabel("Status of Write three-piece auto")).toHaveCount(0);
  // Their right-click menu offers only what they can do.
  await page.getByRole("button", { name: "Write three-piece auto" }).click({ button: "right" });
  const memberMenu = page.getByRole("menu", { name: "Actions for Write three-piece auto" });
  await expect(memberMenu.getByRole("menuitem", { name: "Join card" })).toBeVisible();
  await expect(memberMenu.getByRole("menuitem", { name: "Copy link" })).toBeVisible();
  await expect(memberMenu.getByRole("menuitem", { name: "Delete" })).toHaveCount(0);
  await expect(memberMenu.getByRole("menuitemradio")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(memberMenu).toBeHidden();
  await page.getByRole("button", { name: "Write three-piece auto" }).click();
  // Members see the card read-only but can still join the conversation.
  const card = page.getByRole("dialog");
  await expect(card.getByLabel("Title")).toHaveAttribute("readonly", "");
  await expect(card.getByLabel("Due date")).toBeDisabled();
  await expect(card.getByRole("button", { name: "Add members" })).toHaveCount(0);
  await expect(card.getByRole("button", { name: "Delete task" })).toHaveCount(0);
  // They can put themselves on a card, but there is no way to take anyone off.
  await card.getByRole("button", { name: "Join" }).click();
  await expect(card.getByRole("button", { name: "Join" })).toHaveCount(0);
  await expect
    .poll(async () => (await adminDb().collection("tasks").where("title", "==", "Write three-piece auto").get()).docs[0]?.get("assigneeIds")?.length)
    .toBe(1);
  await card.getByLabel("Write a comment").fill("I can help Thursday.");
  await page.keyboard.press("Enter");
  await expect(card.getByText("I can help Thursday.")).toBeVisible();
  await card.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(card.getByText("I can help Thursday.")).toHaveCount(0);
  await page.keyboard.press("Escape");
  // And they can add cards.
  await page.keyboard.press("c");
  await page.keyboard.type("Bring laptop chargers");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Not started" }).getByRole("button", { name: /Bring laptop chargers/ })).toBeVisible();
  await page.keyboard.press("Escape");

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
  // A second tab of the same person: only one tab holds the live stream and passes changes on.
  const secondTab = await page.context().newPage();
  await secondTab.goto("/subteams/programming");
  await expect(secondTab.getByRole("button", { name: "Write three-piece auto" })).toBeVisible();

  const exec = await browser.newPage();
  await login(exec, "exec");
  await exec.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Programming" }).click();
  await exec.getByRole("button", { name: "New task" }).click();
  await exec.getByLabel("Task title").fill("Tune shooter feedforward");
  await exec.getByRole("dialog").getByRole("button", { name: "Add task" }).click();
  await expect(exec.getByRole("dialog").getByLabel("Title")).toHaveValue("Tune shooter feedforward");
  await expect(page.getByRole("button", { name: "Tune shooter feedforward" })).toBeVisible({ timeout: 10_000 });
  // Background tabs catch up as soon as they are looked at.
  await secondTab.bringToFront();
  await expect(secondTab.getByRole("button", { name: "Tune shooter feedforward" })).toBeVisible({ timeout: 10_000 });
  await page.bringToFront();
  await secondTab.close();

  // Comments show up on a card someone else has open.
  await page.getByRole("button", { name: "Tune shooter feedforward" }).click();
  await exec.getByLabel("Write a comment").fill("Starting on this tonight.");
  await exec.keyboard.press("Enter");
  await expect(page.getByRole("dialog").getByText("Starting on this tonight.")).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press("Escape");

  // A ping in a comment reaches the bell at the top right, live, in the person's colour.
  await exec.getByLabel("Write a comment").click();
  await exec.keyboard.type("@memb");
  await exec.getByRole("listbox", { name: "Mention" }).getByRole("option", { name: /member/ }).first().click();
  await exec.keyboard.type("can you take this?");
  await exec.keyboard.press("Enter");
  const chip = exec.getByRole("dialog").locator(".mention", { hasText: "@member" });
  await expect(chip).toBeVisible();
  const tone = await chip.evaluate((el) => [getComputedStyle(el).getPropertyValue("--tone"), getComputedStyle(el).getPropertyValue("--sub-green")]);
  expect(tone[0]).toBe(tone[1]);
  await page.getByRole("button", { name: "Notifications, 1 unread" }).click({ timeout: 10_000 });
  await expect(page.getByRole("button", { name: /exec mentioned you in Tune shooter feedforward/ })).toBeVisible();
  await shot(page, "07-bell");
  await page.getByRole("button", { name: /exec mentioned you in Tune shooter feedforward/ }).click();
  await expect(page.getByRole("dialog").getByLabel("Title")).toHaveValue("Tune shooter feedforward");
  await expect(page.getByRole("button", { name: "Notifications", exact: true })).toBeVisible({ timeout: 10_000 });
  await exec.close();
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
  await page.getByRole("button", { name: "Rename member" }).click();
  await page.getByLabel("New name for member").fill("Sam Rivera");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Renamed to Sam Rivera")).toBeVisible();
  await page.getByRole("button", { name: "Rename Sam Rivera" }).click();
  await page.getByLabel("New name for Sam Rivera").fill("member");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Renamed to member")).toBeVisible();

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

test("a card's right-click menu changes it without opening it", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await login(page, "exec");
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Programming" }).click();
  const cardButton = page.getByRole("button", { name: "Write three-piece auto" });
  const menu = page.getByRole("menu", { name: "Actions for Write three-piece auto" });
  const taskDoc = async () => (await adminDb().collection("tasks").where("title", "==", "Write three-piece auto").get()).docs;

  await cardButton.click({ button: "right" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Open card" })).toBeFocused();
  await shot(page, "03a-card-menu");
  await menu.getByRole("menuitemradio", { name: "Urgent" }).click();
  await expect(menu).toBeHidden();
  await expect.poll(async () => (await taskDoc())[0]?.get("priority")).toBe("urgent");

  // From the keyboard: Shift+F10 opens it under the card, arrows move, Escape hands focus back.
  await cardButton.focus();
  await page.keyboard.press("Shift+F10");
  await expect(menu.getByRole("menuitem", { name: "Open card" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "Change members" })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(menu.getByRole("menuitem", { name: "Delete" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(cardButton).toBeFocused();

  await cardButton.click({ button: "right" });
  await menu.getByRole("menuitemradio", { name: "In progress" }).click();
  await expect(page.getByRole("region", { name: "In progress" }).getByRole("button", { name: "Write three-piece auto" })).toBeVisible();

  // Edit dates opens the card with the due date ready.
  await cardButton.click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Edit dates" }).click();
  await expect(page.getByRole("dialog").getByLabel("Due date")).toBeFocused();
  await page.keyboard.press("Escape");

  // A copied link opens the card.
  await cardButton.click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Copy link" }).click();
  await expect(page.getByText("Link copied")).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain(`?task=${(await taskDoc())[0].id}`);
  await page.goto(link);
  await expect(page.getByRole("dialog").getByLabel("Title")).toHaveValue("Write three-piece auto");
  await expect(page).not.toHaveURL(/task=/);
  await page.keyboard.press("Escape");

  // Duplicate lands right after the original; deleting asks first.
  await cardButton.click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(page.getByRole("button", { name: "Write three-piece auto" })).toHaveCount(2);
  await expect.poll(async () => (await taskDoc()).map((d) => d.get("priority"))).toEqual(["urgent", "urgent"]);
  await page.getByRole("button", { name: "Write three-piece auto" }).nth(1).click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Delete" }).click();
  await expect(menu.getByText("Delete this task and its comments?")).toBeVisible();
  await menu.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await expect(page.getByText("Task deleted")).toBeVisible();
  await expect(page.getByRole("button", { name: "Write three-piece auto" })).toHaveCount(1);
});

test("executive deletes a task", async ({ page }) => {
  await login(page, "exec");
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Programming" }).click();
  await page.getByRole("button", { name: "Write three-piece auto" }).click();
  await page.getByRole("button", { name: "Delete task" }).click();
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

test("tasks can be started from anywhere: the C key, the palette, a calendar day and a timeline project", async ({ page }) => {
  await login(page, "exec");
  await page.goto("/calendar");
  // C opens a new task with project and due date right in the form.
  // Retry until the page has hydrated and the shortcut is listening.
  await expect(async () => {
    await page.keyboard.press("c");
    await expect(page.getByLabel("Task title")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.getByLabel("Task title").fill("Book the practice field");
  await page.getByRole("dialog").getByLabel("Board").selectOption({ label: "Programming" });
  await setDate(page, page.getByRole("dialog").getByLabel("Due date"), plusDays(today(), 3));
  await page.getByRole("dialog").getByRole("button", { name: "Add task" }).click();
  await expect(page.getByRole("dialog").getByLabel("Title", { exact: true })).toHaveValue("Book the practice field");
  await expect(page.getByRole("dialog").getByLabel("Due date")).toHaveAttribute("data-value", plusDays(today(), 3));
  await page.keyboard.press("Escape");

  // A calendar day offers a task due that day.
  const day = page.locator(`[data-date="${plusDays(today(), 4)}"]`);
  await day.hover();
  await day.getByRole("button", { name: /^Add on/ }).click();
  await day.getByRole("menuitem", { name: "Task due this day" }).click();
  await page.getByLabel("Task title").fill("Print pit banners");
  await page.getByRole("dialog").getByRole("button", { name: "Add task" }).click();
  await expect(page.getByRole("dialog").getByLabel("Title", { exact: true })).toHaveValue("Print pit banners");
  await expect(page.getByRole("dialog").getByLabel("Due date")).toHaveAttribute("data-value", plusDays(today(), 4));
  await page.keyboard.press("Escape");
  await expect(day.getByRole("button", { name: /Print pit banners/ })).toBeVisible();

  // The palette finds tasks by title and opens them.
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByLabel("Search pages and subteams").fill("pit banners");
  await expect(page.getByRole("option", { name: /Print pit banners/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog").getByLabel("Title")).toHaveValue("Print pit banners");
  await page.keyboard.press("Escape");

  // Each timeline project has its own add button, which fills in the project.
  await page.goto("/timeline");
  await page.getByRole("button", { name: "Add task to Swerve drivetrain" }).click();
  await expect(page.getByRole("dialog").getByLabel("Project")).toHaveValue(/.+/);
  await page.keyboard.press("Escape");
});
