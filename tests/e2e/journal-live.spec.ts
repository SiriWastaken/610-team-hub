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
