import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/lib/domain";
import { ForbiddenError } from "@/lib/permissions";
import { adminAuth, db } from "@/server/firebase-admin";
import { createSubteam, deleteSubteam, updateSubteam } from "@/server/services/subteams";
import { createTask } from "@/server/services/tasks";
import { changeRole, createInvitation, deleteUser, renameUser, revokeInvitation, setUserDisabled } from "@/server/services/users";
import { createSession } from "@/server/session";
import { listAuditLog } from "@/server/queries";
import { auditActions, emulatorIdToken, makeSubteam, makeUser, resetEmulators } from "./helpers";

let member: Actor, exec: Actor, mentor: Actor;
const sub = { name: "Programming", color: "blue" };

beforeEach(async () => {
  await resetEmulators();
  [member, exec, mentor] = await Promise.all([makeUser("member"), makeUser("executive"), makeUser("mentor")]);
});

describe("subteams (mentor only)", () => {
  it("lets mentors create, rename, and rejects duplicates", async () => {
    const s = await createSubteam(mentor, sub);
    expect(s).toMatchObject({ id: "programming", name: "Programming", color: "blue" });
    await expect(createSubteam(mentor, sub)).rejects.toThrow(/already exists/);
    await updateSubteam(mentor, s.id, { ...sub, name: "Software" });
    expect((await db().doc("subteams/programming").get()).get("name")).toBe("Software");
  });

  it("blocks executives and members from managing subteams", async () => {
    await expect(createSubteam(exec, sub)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createSubteam(member, sub)).rejects.toBeInstanceOf(ForbiddenError);
    await createSubteam(mentor, sub);
    await expect(updateSubteam(exec, "programming", sub)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(deleteSubteam(exec, "programming", "Programming")).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("requires the exact name to delete, then removes the board's tasks", async () => {
    await createSubteam(mentor, sub);
    await createTask(exec, { title: "A", subteamId: "programming" });
    await createTask(exec, { title: "B", subteamId: "programming" });
    await expect(deleteSubteam(mentor, "programming", "programming")).rejects.toThrow(/exactly/);
    await deleteSubteam(mentor, "programming", "Programming");
    expect((await db().doc("subteams/programming").get()).exists).toBe(false);
    expect((await db().collection("tasks").get()).size).toBe(0);
    expect(await auditActions()).toEqual(expect.arrayContaining(["subteam.create", "subteam.delete"]));
  });
});

describe("user and invitation management (mentor only)", () => {
  it("lets mentors change other users' roles but not their own", async () => {
    await changeRole(mentor, { uid: member.uid, role: "executive" });
    expect((await db().doc(`users/${member.uid}`).get()).get("role")).toBe("executive");
    await expect(changeRole(mentor, { uid: mentor.uid, role: "member" })).rejects.toThrow(/own role/);
    expect(await auditActions()).toContain("user.role");
  });

  it("prevents executives and members from changing roles, including their own", async () => {
    await expect(changeRole(exec, { uid: exec.uid, role: "mentor" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(changeRole(member, { uid: member.uid, role: "executive" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(changeRole(exec, { uid: member.uid, role: "executive" })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await db().doc(`users/${exec.uid}`).get()).get("role")).toBe("executive");
  });

  it("handles invitations", async () => {
    await expect(createInvitation(exec, { email: "new@example.test", role: "member" })).rejects.toBeInstanceOf(ForbiddenError);
    const inv = await createInvitation(mentor, { email: "New@Example.test", role: "executive" });
    expect(inv).toMatchObject({ email: "new@example.test", role: "executive", acceptedAt: null });
    await expect(createInvitation(mentor, { email: "new@example.test", role: "member" })).rejects.toThrow(/already been invited/);
    await expect(createInvitation(mentor, { email: "member@example.test", role: "member" })).rejects.toThrow(/already has an account/);
    await expect(createInvitation(mentor, { email: "x@example.test", role: "owner" })).rejects.toThrow();
    await expect(createInvitation(mentor, { email: "coach@example.test", role: "mentor" })).resolves.toMatchObject({ role: "mentor" });
    await revokeInvitation(mentor, "new@example.test");
    expect((await db().doc("invitations/new@example.test").get()).exists).toBe(false);
  });

  it("lets mentors disable others but not themselves", async () => {
    await expect(setUserDisabled(exec, member.uid, true)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setUserDisabled(mentor, mentor.uid, true)).rejects.toThrow(/own account/);
    await setUserDisabled(mentor, member.uid, true);
    expect((await db().doc(`users/${member.uid}`).get()).get("disabled")).toBe(true);
  });
});

describe("renaming and ADMIN_EMAILS admins", () => {
  it("lets mentors rename people, with an audit entry, and refuses everyone else", async () => {
    await renameUser(mentor, { uid: member.uid, displayName: "  Sam Rivera " });
    expect((await db().doc(`users/${member.uid}`).get()).get("displayName")).toBe("Sam Rivera");
    expect(await auditActions()).toContain("user.rename");
    await expect(renameUser(exec, { uid: member.uid, displayName: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(renameUser(mentor, { uid: member.uid, displayName: " " })).rejects.toThrow(/Enter a name/);
  });

  it("lets admins do what mentors do, except manage mentors", async () => {
    const admin = { ...exec, admin: true };
    const s = await createSubteam(admin, sub);
    await updateSubteam(admin, s.id, { ...sub, name: "Software" });
    await renameUser(admin, { uid: member.uid, displayName: "Renamed by admin" });
    await changeRole(admin, { uid: member.uid, role: "executive" });
    await changeRole(admin, { uid: member.uid, role: "member" });
    await setUserDisabled(admin, member.uid, true);
    await setUserDisabled(admin, member.uid, false);
    await createInvitation(admin, { email: "coach@example.test", role: "mentor" });
    await expect(listAuditLog(admin)).resolves.not.toHaveLength(0);
    // Mentors are off limits.
    await expect(changeRole(admin, { uid: member.uid, role: "mentor" })).rejects.toThrow(/Only mentors/);
    await expect(changeRole(admin, { uid: mentor.uid, role: "member" })).rejects.toThrow(/Only mentors/);
    await expect(setUserDisabled(admin, mentor.uid, true)).rejects.toThrow(/Only mentors/);
    await expect(renameUser(admin, { uid: mentor.uid, displayName: "x" })).rejects.toThrow(/Only mentors/);
    await expect(deleteUser(admin, mentor.uid, "mentor")).rejects.toBeInstanceOf(ForbiddenError);
    expect((await db().doc(`users/${mentor.uid}`).get()).data()).toMatchObject({ role: "mentor", disabled: false, displayName: "mentor" });
    // A mentor who is also listed is just a mentor.
    await changeRole({ ...mentor, admin: true }, { uid: exec.uid, role: "mentor" });
  });

  it("reads ADMIN_EMAILS on the server: listed emails can sign in and get the admin flag", async () => {
    vi.stubEnv("ADMIN_EMAILS", "someone@gmail.test, Boss@Example.test");
    expect((await createSession(await emulatorIdToken("boss@example.test"))).ok).toBe(true);
    expect(await createSession(await emulatorIdToken("other@example.test"))).toEqual({ ok: false, reason: "no-access" });
    const { isAdminEmail } = await import("@/server/admins");
    expect(isAdminEmail("BOSS@example.test")).toBe(true);
    expect(isAdminEmail("boss@example.test.evil")).toBe(false);
    vi.unstubAllEnvs();
    expect(isAdminEmail("boss@example.test")).toBe(false);
  });

  it("deletes members for real, keeps their work, and refuses anyone above member", async () => {
    const admin = { ...exec, admin: true };
    await makeSubteam();
    const t = await createTask(mentor, { title: "Wire intake", subteamId: "programming", assigneeIds: [member.uid, mentor.uid] });
    await db().doc("tasks/legacy").set({ title: "Old", subteamId: "programming", assigneeId: member.uid });
    await expect(deleteUser(exec, member.uid, "member")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(deleteUser(admin, member.uid, "wrong")).rejects.toThrow(/exactly/);
    await expect(deleteUser(admin, mentor.uid, "mentor")).rejects.toThrow(/Only members/);
    await expect(deleteUser(mentor, exec.uid, "executive")).rejects.toThrow(/Only members/);
    await deleteUser(admin, member.uid, "member");
    expect((await db().doc(`users/${member.uid}`).get()).exists).toBe(false);
    expect((await db().doc(`tasks/${t.id}`).get()).get("assigneeIds")).toEqual([mentor.uid]);
    expect((await db().doc("tasks/legacy").get()).get("assigneeId")).toBeUndefined();
    expect(await auditActions()).toContain("user.delete");
    await expect(deleteUser(mentor, member.uid, "member")).rejects.toThrow(/not found/);
  });

  it("deleting a member also removes their sign-in account", async () => {
    await createSession(await emulatorIdToken("leaver@crescentschool.org"));
    const { uid } = await adminAuth().getUserByEmail("leaver@crescentschool.org");
    await deleteUser(mentor, uid, "leaver");
    await expect(adminAuth().getUser(uid)).rejects.toThrow();
  });
});
