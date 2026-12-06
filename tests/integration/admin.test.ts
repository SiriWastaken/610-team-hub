import { beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "@/lib/domain";
import { ForbiddenError } from "@/lib/permissions";
import { db } from "@/server/firebase-admin";
import { createSubteam, deleteSubteam, updateSubteam } from "@/server/services/subteams";
import { createTask } from "@/server/services/tasks";
import { changeRole, createInvitation, revokeInvitation, setUserDisabled } from "@/server/services/users";
import { auditActions, makeUser, resetEmulators } from "./helpers";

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
    await expect(createInvitation(mentor, { email: "x@example.test", role: "mentor" })).rejects.toThrow();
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
