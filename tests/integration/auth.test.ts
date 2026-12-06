import { beforeEach, describe, expect, it } from "vitest";
import { adminAuth, db } from "@/server/firebase-admin";
import { createSession } from "@/server/session";
import { createInvitation, setUserDisabled } from "@/server/services/users";
import { emulatorIdToken, makeUser, resetEmulators } from "./helpers";

beforeEach(resetEmulators);

describe("sign-in and sessions", () => {
  it("refuses people who were not invited", async () => {
    const token = await emulatorIdToken("stranger@example.test");
    expect(await createSession(token)).toEqual({ ok: false, reason: "no-access" });
    expect((await db().collection("users").get()).size).toBe(0);
  });

  it("admits invited people with exactly the invited role and issues a verifiable session cookie", async () => {
    const mentor = await makeUser("mentor");
    await createInvitation(mentor, { email: "student@example.test", role: "member" });
    const token = await emulatorIdToken("student@example.test");
    const result = await createSession(token);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const decoded = await adminAuth().verifySessionCookie(result.cookie);
    const profile = await db().doc(`users/${decoded.uid}`).get();
    expect(profile.get("role")).toBe("member");
    expect((await db().doc("invitations/student@example.test").get()).get("acceptedAt")).not.toBeNull();
  });

  it("an accepted invitation cannot be reused by a different account", async () => {
    const mentor = await makeUser("mentor");
    await createInvitation(mentor, { email: "student@example.test", role: "executive" });
    expect((await createSession(await emulatorIdToken("student@example.test"))).ok).toBe(true);
    const uid = (await adminAuth().getUserByEmail("student@example.test")).uid;
    await adminAuth().deleteUser(uid);
    expect(await createSession(await emulatorIdToken("student@example.test"))).toEqual({ ok: false, reason: "no-access" });
  });

  it("refuses disabled users", async () => {
    const mentor = await makeUser("mentor");
    await createInvitation(mentor, { email: "student@example.test", role: "member" });
    await createSession(await emulatorIdToken("student@example.test"));
    const uid = (await adminAuth().getUserByEmail("student@example.test")).uid;
    await setUserDisabled(mentor, uid, true);
    expect(await createSession(await emulatorIdToken("student@example.test"))).toEqual({ ok: false, reason: "no-access" });
  });

  it("refuses an invited email whose ownership is not verified", async () => {
    const mentor = await makeUser("mentor");
    await createInvitation(mentor, { email: "student@example.test", role: "executive" });
    expect(await createSession(await emulatorIdToken("student@example.test", false))).toEqual({ ok: false, reason: "no-access" });
  });

  it("rejects forged tokens", async () => {
    await expect(createSession("not-a-token")).rejects.toThrow();
  });
});
