import { beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "@/lib/domain";
import { ForbiddenError } from "@/lib/permissions";
import { ValidationError } from "@/lib/validation";
import { db } from "@/server/firebase-admin";
import {
  addAttachment,
  addComment,
  arrangeTasks,
  createTask,
  deleteComment,
  deleteTask,
  joinTask,
  listComments,
  removeAttachment,
  setTaskStatus,
  updateTask,
} from "@/server/services/tasks";
import { getTimelineSettings } from "@/server/queries";
import { setCriticalPath } from "@/server/services/settings";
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

  it("lets members add tasks and join them, but not assign or remove anyone else", async () => {
    const mine = await createTask(member, { ...base(), assigneeIds: [member.uid] });
    expect(mine.assigneeIds).toEqual([member.uid]);
    await expect(createTask(member, { ...base(), assigneeIds: [exec.uid] })).rejects.toBeInstanceOf(ForbiddenError);
    const t = await createTask(exec, { ...base(), assigneeIds: [exec.uid] });
    await joinTask(member, t.id);
    await joinTask(member, t.id); // joining twice changes nothing
    expect((await db().doc(`tasks/${t.id}`).get()).get("assigneeIds")).toEqual([exec.uid, member.uid]);
    await expect(updateTask(member, t.id, { assigneeIds: [member.uid] })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await db().collection("tasks").get()).size).toBe(2);
  });

  it("validates input", async () => {
    await expect(createTask(exec, { ...base(), title: "  " })).rejects.toBeInstanceOf(ValidationError);
    await expect(createTask(exec, { ...base(), dueDate: "2027-02-30" })).rejects.toBeInstanceOf(ValidationError);
    await expect(createTask(exec, { ...base(), startDate: "2027-02-01" })).rejects.toThrow(/Start date/);
    await expect(createTask(exec, { ...base(), status: "done" })).rejects.toBeInstanceOf(ValidationError);
    await expect(createTask(exec, { ...base(), subteamId: "nope" })).rejects.toThrow(/no longer exists/);
    await expect(createTask(exec, { ...base(), assigneeIds: ["ghost"] })).rejects.toThrow(/no longer exists/);
  });
});

describe("task editing and completion", () => {
  it("updates fields and tracks completion time", async () => {
    const t = await createTask(exec, base());
    const edited = await updateTask(exec, t.id, { ...base(), title: "Build intake v2", status: "completed", assigneeIds: [member.uid] });
    expect(edited).toMatchObject({ title: "Build intake v2", status: "completed", assigneeIds: [member.uid], updatedBy: exec.uid });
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

describe("timeline order", () => {
  it("lets anyone save a group's row order without touching the cards' content", async () => {
    const a = await createTask(exec, base());
    const b = await createTask(exec, base());
    await arrangeTasks(member, [b.id, a.id]);
    const [sa, sb] = await Promise.all([a, b].map((t) => db().doc(`tasks/${t.id}`).get()));
    expect([sb.get("ganttOrder"), sa.get("ganttOrder")]).toEqual([1024, 2048]);
    await expect(arrangeTasks(member, [a.id, a.id])).rejects.toBeInstanceOf(ValidationError);
    await expect(arrangeTasks(member, [a.id, "ghost"])).rejects.toThrow(/not found/i);
  });
});

describe("critical path setting", () => {
  it("lets executives and mentors turn it off and on for everyone, but not members", async () => {
    const shown = async () => (await getTimelineSettings(member)).criticalPath;
    expect(await shown()).toBe(true);
    await expect(setCriticalPath(member, false)).rejects.toBeInstanceOf(ForbiddenError);
    await setCriticalPath(exec, false);
    expect((await db().doc("settings/timeline").get()).get("criticalPath")).toBe(false);
    await setCriticalPath(mentor, true);
    expect((await db().doc("settings/timeline").get()).get("criticalPath")).toBe(true);
    await expect(setCriticalPath(exec, "yes")).rejects.toBeInstanceOf(ValidationError);
    expect(await auditActions()).toContain("settings.criticalPath");
  });
});

describe("card edits", () => {
  it("saves only the fields sent, so edits to different fields never overwrite each other", async () => {
    const t = await createTask(exec, base());
    await Promise.all([updateTask(exec, t.id, { title: "Renamed" }), updateTask(mentor, t.id, { assigneeIds: [member.uid, exec.uid] })]);
    const saved = (await db().doc(`tasks/${t.id}`).get()).data();
    expect(saved).toMatchObject({ title: "Renamed", assigneeIds: [member.uid, exec.uid], priority: "high", dueDate: "2027-01-20" });
    // The merged task is still validated as a whole.
    await expect(updateTask(exec, t.id, { startDate: "2027-02-01" })).rejects.toThrow(/before the due date/);
  });

  it("lets anyone comment, and only the author or a mentor delete", async () => {
    const t = await createTask(exec, base());
    await addComment(member, t.id, { body: "I can help" });
    await addComment(exec, t.id, { body: "Thanks" });
    const [mine, theirs] = await listComments(member, t.id);
    expect((await db().doc(`tasks/${t.id}`).get()).get("commentCount")).toBe(2);
    await expect(deleteComment(member, t.id, theirs.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(deleteComment(exec, t.id, mine.id)).rejects.toBeInstanceOf(ForbiddenError);
    await deleteComment(member, t.id, mine.id);
    await deleteComment(mentor, t.id, theirs.id);
    expect(await listComments(member, t.id)).toEqual([]);
    expect((await db().doc(`tasks/${t.id}`).get()).get("commentCount")).toBe(0);
    await expect(addComment(member, t.id, { body: " " })).rejects.toBeInstanceOf(ValidationError);
  });

  it("attaches http links, marks Drive links, and refuses other schemes and members", async () => {
    const t = await createTask(exec, base());
    await addAttachment(exec, t.id, { url: "https://docs.google.com/document/d/abc/edit", title: "CAD notes" });
    await addAttachment(exec, t.id, { url: "https://example.com/spec.pdf" });
    await expect(addAttachment(exec, t.id, { url: "javascript:alert(1)" })).rejects.toBeInstanceOf(ValidationError);
    await expect(addAttachment(member, t.id, { url: "https://example.com" })).rejects.toBeInstanceOf(ForbiddenError);
    const attachments = (await db().doc(`tasks/${t.id}`).get()).get("attachments");
    expect(attachments.map((a: { kind: string }) => a.kind)).toEqual(["drive", "link"]);
    await removeAttachment(exec, t.id, attachments[0].id);
    expect((await db().doc(`tasks/${t.id}`).get()).get("attachments")).toHaveLength(1);
  });

  it("deleting a task removes its comments", async () => {
    const t = await createTask(exec, base());
    await addComment(member, t.id, { body: "Hello" });
    await deleteTask(exec, t.id);
    expect((await db().collection(`tasks/${t.id}/comments`).get()).size).toBe(0);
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
