import { expect, type Page } from "@playwright/test";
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
