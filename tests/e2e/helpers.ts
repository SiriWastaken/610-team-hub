import { expect, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

export const PASSWORD = "e2e-password-1";
const app = () => getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT });
export const adminDb = () => getFirestore(app());
export const adminAuth = () => getAuth(app());

export async function resetAndSeed(): Promise<void> {
  const project = process.env.GCLOUD_PROJECT;
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${project}/databases/(default)/documents`, { method: "DELETE" });
  await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/emulator/v1/projects/${project}/accounts`, { method: "DELETE" });
  const users: [string, string, string][] = [
    [process.env.DEV_ADMIN_USERNAME ?? "admin", process.env.DEV_ADMIN_PASSWORD ?? "", "mentor"],
    ["exec", PASSWORD, "executive"],
    ["member", PASSWORD, "member"],
  ];
  for (const [username, password, role] of users) {
    const email = `${username}@teamhub-dev.test`;
    const { uid } = await adminAuth().createUser({ email, password, displayName: username, emailVerified: true });
    await adminDb().doc(`users/${uid}`).set({
      email,
      displayName: username,
      photoURL: null,
      role,
      disabled: false,
      createdAt: FieldValue.serverTimestamp(),
      lastLoginAt: null,
    });
  }
}

export async function login(page: Page, username: string, password = PASSWORD): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByTestId("current-user")).toHaveText(username);
}

export const loginAdmin = (page: Page) => login(page, process.env.DEV_ADMIN_USERNAME ?? "admin", process.env.DEV_ADMIN_PASSWORD);

/** Today's date in the team's time zone, matching the server. */
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date());
export const plusDays = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Drives the Auth emulator's stand-in for Google's account chooser. */
export async function googleSignIn(page: Page, context: BrowserContext, email: string, name: string): Promise<void> {
  await page.goto("/login");
  const popupPromise = context.waitForEvent("page");
  await page.getByRole("button", { name: "Continue with Google" }).click();
  const popup = await popupPromise;
  await popup.waitForLoadState("load");
  const emailField = popup.getByLabel("Email");
  // The chooser attaches its click handlers after load, so retry until the form opens.
  await expect(async () => {
    await popup.getByRole("button", { name: /add new account/i }).click();
    await expect(emailField).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await emailField.fill(email);
  await popup.getByLabel("Display name").fill(name);
  await popup.getByRole("button", { name: /sign in with google/i }).click();
}

/** Drags with real pointer moves in steps, the way a person does, and drops onto the top part of `to`. */
export async function pointerDrag(page: Page, from: Locator, to: Locator): Promise<void> {
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + 12);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(a.x + a.width / 2 + ((b.x - a.x) * i) / 12, a.y + 12 + ((b.y + 4 - a.y - 12) * i) / 12);
  await page.mouse.up();
}

/** Sets a date field the way a person would: open its calendar, type the date, press Enter. */
export async function setDate(page: Page, field: Locator, date: string): Promise<void> {
  await field.click();
  const typed = page.getByRole("dialog", { name: "Calendar" }).getByLabel("Type a date");
  await typed.fill(date);
  await typed.press("Enter");
  await expect(field).toHaveAttribute("data-value", date);
}
