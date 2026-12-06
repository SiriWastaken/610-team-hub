import { expect, test } from "@playwright/test";
import { adminDb, googleSignIn, login, loginAdmin } from "./helpers";

test("signed-out visitors are sent to sign in", async ({ page }) => {
  await page.goto("/calendar");
  await expect(page).toHaveURL(/\/login\?next=%2Fcalendar/);
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
});

test("wrong password shows an error and no session", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("admin");
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Incorrect username or password." })).toBeVisible();
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
});

test("local admin signs in as a mentor without Google and can sign out", async ({ page }) => {
  await loginAdmin(page);
  await expect(page.getByText("Mentor", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Admin" })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
});

test("the dev password never reaches the browser", async ({ page }) => {
  const bodies: string[] = [];
  page.on("response", async (r) => {
    if (r.url().includes("/_next/") || r.request().resourceType() === "document") bodies.push(await r.text().catch(() => ""));
  });
  await loginAdmin(page);
  await page.reload();
  const secret = process.env.DEV_ADMIN_PASSWORD as string;
  expect(bodies.length).toBeGreaterThan(0);
  for (const b of bodies) expect(b).not.toContain(secret);
});

test("Google sign-in admits an invited account with the invited role", async ({ page, context }) => {
  await adminDb().doc("invitations/new.student@example.test").set({ role: "member", invitedBy: "e2e", createdAt: new Date(), acceptedAt: null });
  await googleSignIn(page, context, "new.student@example.test", "New Student");
  await expect(page.getByTestId("current-user")).toHaveText("New Student");
  await expect(page.getByText("Member", { exact: true })).toBeVisible();
});

test("Google sign-in refuses an account that was not invited", async ({ page, context }) => {
  await googleSignIn(page, context, "stranger@example.test", "Stranger");
  await expect(page.getByRole("alert").filter({ hasText: "need an invitation from a mentor" })).toBeVisible();
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
});

test("members cannot reach the admin page", async ({ page }) => {
  await login(page, "member");
  await expect(page.getByRole("link", { name: "Admin" })).toHaveCount(0);
  await page.goto("/admin");
  await expect(page.getByText("This page does not exist or you do not have access to it.")).toBeVisible();
});

// VS Code dev tunnels rewrite Origin and Host to localhost and send the public host in x-forwarded-host.
test.describe("through a dev tunnel", () => {
  test.use({ extraHTTPHeaders: { "x-forwarded-host": "abc123-3100.usw2.devtunnels.ms" } });

  test("a school account signs in with Google", async ({ page, context }) => {
    await googleSignIn(page, context, "tunnel.student@crescentschool.org", "Tunnel Student");
    await expect(page.getByTestId("current-user")).toHaveText("Tunnel Student");
  });

  test("server actions still work", async ({ page }) => {
    await loginAdmin(page);
    await page.goto("/admin");
    await page.getByRole("button", { name: "New subteam" }).click();
    await page.getByLabel("Name", { exact: true }).fill("Tunnel check");
    await page.getByRole("button", { name: "Create subteam" }).click();
    await expect(page.getByText("Created Tunnel check")).toBeVisible();
    const db = adminDb();
    const made = await db.collection("subteams").where("name", "==", "Tunnel check").get();
    await Promise.all(made.docs.map((d) => d.ref.delete()));
    const logged = await db.collection("auditLogs").where("summary", "==", 'Created subteam "Tunnel check"').get();
    await Promise.all(logged.docs.map((d) => d.ref.delete()));
  });
});
