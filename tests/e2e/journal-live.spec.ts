import { expect, test } from "@playwright/test";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb, login, loginAdmin, today } from "./helpers";

test("an older entry opens, edits reach other people quickly, and undo only undoes your own", async ({ page, browser }) => {
  // Written before live editing existed: only a Markdown body, no shared document yet.
  const ref = adminDb().collection("journal").doc();
  await ref.set({
    date: today(),
    title: "Older notes",
    body: "Intake **works**.\n\n- Check belts",
    folder: "",
    visibleTo: "member",
    authorId: "someone",
    updatedBy: "someone",
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  const mentor = await browser.newPage();
  try {
    await login(page, "exec");
    await page.goto(`/journal/${ref.id}`);
    const mine = page.getByLabel("Entry", { exact: true });
    await expect(mine.locator("strong")).toHaveText("works");
    await expect(mine.getByRole("listitem")).toHaveText("Check belts");

    await loginAdmin(mentor);
    await mentor.goto(page.url());
    const theirs = mentor.getByLabel("Entry", { exact: true });
    await expect(theirs).toContainText("Check belts");

    // A change shows up for the other person within a couple of seconds.
    await mine.getByText("Check belts").click();
    await page.keyboard.press("End");
    const started = Date.now();
    await page.keyboard.type(" twice");
    await expect(theirs).toContainText("Check belts twice", { timeout: 5000 });
    test.info().annotations.push({ type: "latency", description: `${Date.now() - started} ms from typing to the other screen` });

    // The other person adds to the first line. Undo takes back only what you wrote.
    await theirs.getByText("Intake").click();
    await mentor.keyboard.press("End");
    await mentor.keyboard.type(" Fast.");
    await expect(mine).toContainText("Fast.", { timeout: 5000 });
    await mine.getByText("Check belts twice").click(); // puts the caret back in the editor
    await page.keyboard.press("ControlOrMeta+z");
    await expect(mine.getByRole("listitem")).toHaveText("Check belts");
    await expect(mine).toContainText("Fast.");
    await expect(theirs.getByRole("listitem")).toHaveText("Check belts", { timeout: 5000 });
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(mine.getByRole("listitem")).toHaveText("Check belts twice");
    await expect(theirs.getByRole("listitem")).toHaveText("Check belts twice", { timeout: 5000 });

    // The Markdown copy used by the entry list follows.
    await expect
      .poll(async () => (await ref.get()).get("body"), { timeout: 15_000 })
      .toBe("Intake **works**. Fast.\n\n- Check belts twice");
  } finally {
    await mentor.close();
    await adminDb().recursiveDelete(ref); // other tests expect an empty journal
  }
});

const entryDoc = (body: string, title: string, over: object = {}) => ({
  date: today(),
  title,
  body,
  folder: "",
  visibleTo: "member",
  authorId: "someone",
  updatedBy: "someone",
  createdAt: FieldValue.serverTimestamp(),
  updatedAt: FieldValue.serverTimestamp(),
  ...over,
});

test("Tab indents a bullet, Ctrl+Z undoes it, old &nbsp; lines open empty, deleted task links are crossed out", async ({ page }) => {
  const gone = adminDb().collection("tasks").doc("gone-task");
  const ref = adminDb().collection("journal").doc();
  await ref.set(entryDoc('- First point\n- &nbsp;\n\n[@ id="task:gone-task" label="Old goal"]', "Bullets"));
  try {
    await login(page, "exec");
    await page.goto(`/journal/${ref.id}`);
    const entry = page.getByLabel("Entry", { exact: true });
    await expect(entry).toContainText("First point");
    await expect(entry).not.toContainText("&nbsp;");
    // No task has this id: the link is crossed out and does nothing.
    await expect(entry.locator(".mention-gone")).toHaveText("Old goal");

    await entry.getByText("First point").click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Second point");
    await page.keyboard.press("Tab");
    await expect(entry.locator("li li")).toHaveText("Second point");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(entry.locator("li li")).toHaveCount(0);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(entry.locator("li li")).toHaveText("Second point");
    await page.keyboard.press("Shift+Tab");
    await expect(entry.locator("li li")).toHaveCount(0);
  } finally {
    await adminDb().recursiveDelete(ref);
    await gone.delete();
  }
});

test("right-click an entry in the list to move it to a folder or delete it, without opening it", async ({ page }) => {
  const a = adminDb().collection("journal").doc();
  const b = adminDb().collection("journal").doc();
  await a.set(entryDoc("A", "Alpha entry"));
  await b.set(entryDoc("B", "Beta entry", { folder: "Build season" }));
  try {
    await login(page, "exec");
    await page.goto("/journal");
    const list = page.getByRole("navigation", { name: "Journal entries" });
    await list.getByRole("link", { name: /Alpha entry/ }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Build season" }).click();
    await expect.poll(async () => (await a.get()).get("folder")).toBe("Build season");

    await list.getByRole("link", { name: /Beta entry/ }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Delete entry" }).click();
    await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
    await expect.poll(async () => (await b.get()).exists).toBe(false);
    await expect(list.getByRole("link", { name: /Beta entry/ })).toHaveCount(0);
  } finally {
    await adminDb().recursiveDelete(a);
    await adminDb().recursiveDelete(b);
  }
});

test("switching between entries and back opens each one every time", async ({ page }) => {
  const a = adminDb().collection("journal").doc();
  const b = adminDb().collection("journal").doc();
  await a.set(entryDoc("Text of alpha", "Alpha"));
  await b.set(entryDoc("Text of beta", "Beta"));
  try {
    await login(page, "exec");
    await page.goto(`/journal/${a.id}`);
    const list = page.getByRole("navigation", { name: "Journal entries" });
    const entry = page.getByLabel("Entry", { exact: true });
    for (const [link, text] of [["Beta", "beta"], ["Alpha", "alpha"], ["Beta", "beta"], ["Alpha", "alpha"]]) {
      await list.getByRole("link", { name: new RegExp(link) }).click();
      await expect(entry).toContainText(`Text of ${text}`);
    }
  } finally {
    await adminDb().recursiveDelete(a);
    await adminDb().recursiveDelete(b);
  }
});
