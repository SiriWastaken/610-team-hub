import { beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "@/lib/domain";
import { ForbiddenError } from "@/lib/permissions";
import { ValidationError } from "@/lib/validation";
import { db } from "@/server/firebase-admin";
import { createTask, deleteTask, setTaskStatus, updateTask } from "@/server/services/tasks";
import { auditActions, makeSubteam, makeUser, resetEmulators } from "./helpers";

let member: Actor, exec: Actor, mentor: Actor, subteamId: string;
const base = () => ({ title: "Build intake", subteamId, priority: "high", dueDate: "2027-01-20" });

beforeEach(async () => {
  await resetEmulators();
  [member, exec, mentor] = await Promise.all([makeUser("member"), makeUser("executive"), makeUser("mentor")]);
  subteamId = await makeSubteam();
});

describe("task creation", () => {
  it("lets executives and mentors create tasks with server timestamps and defaults", async () => {
    const t = await createTask(exec, base());
    expect(t).toMatchObject({ title: "Build intake", status: "not_started", priority: "high", createdBy: exec.uid, dependsOn: [] });
    expect(t.createdAt).toBeGreaterThan(0);
    await expect(createTask(mentor, base())).resolves.toBeDefined();
  });

  it("rejects members", async () => {
    await expect(createTask(member, base())).rejects.toBeInstanceOf(ForbiddenError);
    expect((await db().collection("tasks").get()).size).toBe(0);
  });

  it("validates input", async () => {
    await expect(createTask(exec, { ...base(), title: "  " })).rejects.toBeInstanceOf(ValidationError);
    await expect(createTask(exec, { ...base(), dueDate: "2027-02-30" })).rejects.toBeInstanceOf(ValidationError);
    await expect(createTask(exec, { ...base(), startDate: "2027-02-01" })).rejects.toThrow(/Start date/);
    await expect(createTask(exec, { ...base(), status: "done" })).rejects.toBeInstanceOf(ValidationError);
    await expect(createTask(exec, { ...base(), subteamId: "nope" })).rejects.toThrow(/no longer exists/);
    await expect(createTask(exec, { ...base(), assigneeId: "ghost" })).rejects.toThrow(/no longer exists/);
  });
});

describe("task editing and completion", () => {
  it("updates fields and tracks completion time", async () => {
    const t = await createTask(exec, base());
    const edited = await updateTask(exec, t.id, { ...base(), title: "Build intake v2", status: "completed", assigneeId: member.uid });
    expect(edited).toMatchObject({ title: "Build intake v2", status: "completed", assigneeId: member.uid, updatedBy: exec.uid });
    expect(edited.completedAt).not.toBeNull();

    await setTaskStatus(exec, { taskId: t.id, status: "in_progress" });
    const reopened = (await db().collection("tasks").doc(t.id).get()).data();
    expect(reopened?.status).toBe("in_progress");
    expect(reopened?.completedAt).toBeNull();
  });

  it("rejects member edits and status changes", async () => {
    const t = await createTask(exec, base());
    await expect(updateTask(member, t.id, { ...base(), title: "hijack" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setTaskStatus(member, { taskId: t.id, status: "completed" })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await db().collection("tasks").doc(t.id).get()).get("title")).toBe("Build intake");
  });

  it("rejects self-dependencies and accepts real ones", async () => {
    const a = await createTask(exec, base());
    const b = await createTask(exec, { ...base(), title: "Wire intake", dependsOn: [a.id] });
    expect(b.dependsOn).toEqual([a.id]);
    await expect(updateTask(exec, a.id, { ...base(), dependsOn: [a.id] })).rejects.toThrow(/itself/);
  });
});

describe("task deletion", () => {
  it("deletes, unlinks dependents, and writes an audit entry", async () => {
    const a = await createTask(exec, base());
    const b = await createTask(exec, { ...base(), title: "After", dependsOn: [a.id] });
    await expect(deleteTask(member, a.id)).rejects.toBeInstanceOf(ForbiddenError);
    await deleteTask(exec, a.id);
    expect((await db().collection("tasks").doc(a.id).get()).exists).toBe(false);
    expect((await db().collection("tasks").doc(b.id).get()).get("dependsOn")).toEqual([]);
    expect(await auditActions()).toContain("task.delete");
  });

  it("reports a missing task clearly", async () => {
    await expect(deleteTask(exec, "missing")).rejects.toThrow(/not found/);
  });
});
