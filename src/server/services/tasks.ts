import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import type { Actor, Attachment, Task, TaskComment, TaskStatus } from "@/lib/domain";
import { assertCan, can, ForbiddenError } from "@/lib/permissions";
import { applyChecklistOp, CHECKLIST_LIMITS } from "@/lib/checklists";
import { attachmentInput, checklistOp, commentInput, ganttOrderInput, parse, taskFields, taskInput, taskStatusInput, ValidationError, type TaskInput } from "@/lib/validation";
import { col, toTask } from "../collections";
import { db } from "../firebase-admin";
import { audit, NotFoundError, now } from "./common";
import { discordAssigned, discordMentioned } from "../discord-notify";
import { notifyMentioned } from "./notifications";
import { mentionedUsers } from "@/lib/mentions";

/** Check that every referenced document exists, so a task can never point at nothing. */
async function assertReferences(input: TaskInput, selfId?: string): Promise<void> {
  if (selfId && input.dependsOn.includes(selfId)) {
    throw new ValidationError("A task cannot depend on itself", { dependsOn: "A task cannot depend on itself" });
  }
  const refs = [
    col("subteams").doc(input.subteamId),
    ...(input.projectId ? [col("projects").doc(input.projectId)] : []),
    ...input.assigneeIds.map((id) => col("users").doc(id)),
    ...input.dependsOn.map((id) => col("tasks").doc(id)),
  ];
  const snaps = await db().getAll(...refs);
  const missing = snaps.find((s) => !s.exists);
  if (!missing) return;
  const field = {
    subteams: "subteamId",
    projects: "projectId",
    users: "assigneeIds",
    tasks: "dependsOn",
  }[missing.ref.parent.id] ?? "form";
  throw new ValidationError("A linked item no longer exists", { [field]: "This item no longer exists" });
}

function statusFields(status: TaskStatus, previous?: TaskStatus) {
  if (status === previous) return {};
  return { completedAt: status === "completed" ? now() : null };
}

export async function createTask(actor: Actor, raw: unknown): Promise<Task> {
  assertCan(actor.role, "task:create", actor.admin);
  const input = parse(taskInput, raw);
  // Members may put only themselves on a new card.
  if (!can(actor.role, "task:write", actor.admin) && input.assigneeIds.some((id) => id !== actor.uid)) {
    throw new ForbiddenError("Members can add only themselves to a task.");
  }
  if (!can(actor.role, "task:write", actor.admin) && input.critical) {
    throw new ForbiddenError("Only executives and mentors can put a task on the critical path.");
  }
  await assertReferences(input);
  const ref = col("tasks").doc();
  await ref.set({
    ...input,
    attachments: [],
    checklists: [],
    commentCount: 0,
    // New tasks go to the end of their column unless the board placed them.
    order: input.order ?? Date.now(),
    createdBy: actor.uid,
    updatedBy: actor.uid,
    createdAt: now(),
    updatedAt: now(),
    completedAt: input.status === "completed" ? now() : null,
  });
  const created = toTask(await ref.get());
  discordAssigned(actor, created, created.assigneeIds);
  return created;
}

const EDITABLE = Object.keys(taskFields.shape) as (keyof TaskInput)[];

/**
 * Applies only the fields that were sent, so two people editing different fields of the same card never
 * overwrite each other. The merged task is validated as a whole before anything is written.
 */
export async function updateTask(actor: Actor, taskId: string, raw: unknown): Promise<Task> {
  assertCan(actor.role, "task:write", actor.admin);
  if (typeof raw !== "object" || raw === null) throw new ValidationError("Nothing to update", {});
  const patch = Object.fromEntries(Object.entries(raw).filter(([k, v]) => EDITABLE.includes(k as keyof TaskInput) && v !== undefined));
  const ref = col("tasks").doc(taskId);
  let mentioned: string[] = [];
  let assigned: string[] = [];
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new NotFoundError("Task");
    const current = toTask(snap);
    const merged = parse(taskInput, { ...Object.fromEntries(EDITABLE.map((k) => [k, current[k as keyof Task]])), ...patch });
    await assertReferences(merged, taskId);
    const changes = Object.fromEntries(Object.keys(patch).map((k) => [k, merged[k as keyof TaskInput]]));
    // People newly @mentioned in the description are told.
    const before = new Set(mentionedUsers(current.description));
    const added = "description" in changes ? mentionedUsers(merged.description).filter((uid) => !before.has(uid)) : [];
    const notify = await notifyMentioned(tx, actor, added, { kind: "task", taskId, taskTitle: merged.title });
    notify();
    mentioned = added;
    assigned = "assigneeIds" in changes ? merged.assigneeIds.filter((id) => !current.assigneeIds.includes(id)) : [];
    tx.update(ref, {
      ...changes,
      ...("assigneeIds" in changes ? { assigneeId: FieldValue.delete() } : {}),
      ...("status" in changes ? statusFields(merged.status, current.status) : {}),
      updatedBy: actor.uid,
      updatedAt: now(),
    });
  });
  const updated = toTask(await ref.get());
  discordAssigned(actor, updated, assigned);
  discordMentioned(actor, taskId, mentioned);
  return updated;
}

/** Puts the caller on the card. Members can do this; taking people off needs task:write. */
export async function joinTask(actor: Actor, taskId: string): Promise<void> {
  assertCan(actor.role, "task:join", actor.admin);
  const ref = col("tasks").doc(taskId);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new NotFoundError("Task");
    const ids = toTask(snap).assigneeIds;
    if (ids.includes(actor.uid)) return;
    if (ids.length >= 10) throw new ValidationError("A task can have up to 10 members", {});
    tx.update(ref, { assigneeIds: [...ids, actor.uid], assigneeId: FieldValue.delete(), updatedBy: actor.uid, updatedAt: now() });
  });
}

export async function setTaskStatus(actor: Actor, raw: unknown): Promise<void> {
  assertCan(actor.role, "task:write", actor.admin);
  const { taskId, status, order } = parse(taskStatusInput, raw);
  const ref = col("tasks").doc(taskId);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new NotFoundError("Task");
    tx.update(ref, { status, ...(order === undefined ? {} : { order }), ...statusFields(status, snap.get("status")), updatedBy: actor.uid, updatedAt: now() });
  });
}

/** Saves a timeline group's row order as dragged. Content and updatedAt stay as they are: it is a view arrangement. */
export async function arrangeTasks(actor: Actor, raw: unknown): Promise<void> {
  assertCan(actor.role, "task:arrange", actor.admin);
  const ids = parse(ganttOrderInput, raw);
  const refs = ids.map((id) => col("tasks").doc(id));
  if ((await db().getAll(...refs)).some((s) => !s.exists)) throw new NotFoundError("Task");
  const batch = db().batch();
  refs.forEach((ref, i) => batch.update(ref, { ganttOrder: (i + 1) * 1024 }));
  await batch.commit();
}

export async function deleteTask(actor: Actor, taskId: string): Promise<void> {
  assertCan(actor.role, "task:write", actor.admin);
  const ref = col("tasks").doc(taskId);
  const snap = await ref.get();
  if (!snap.exists) throw new NotFoundError("Task");
  const dependents = await col("tasks").where("dependsOn", "array-contains", taskId).get();
  await db().recursiveDelete(ref.collection("comments"));
  const batch = db().batch();
  batch.delete(ref);
  for (const d of dependents.docs) batch.update(d.ref, { dependsOn: FieldValue.arrayRemove(taskId) });
  audit(batch, actor, "task.delete", "task", taskId, `Deleted task "${snap.get("title")}"`);
  await batch.commit();
}

/** Used when a subteam is deleted: removes all of its tasks in chunks. */
export async function deleteTasksForSubteam(subteamId: string): Promise<number> {
  const tasks = await col("tasks").where("subteamId", "==", subteamId).select().get();
  for (const d of tasks.docs) await db().recursiveDelete(d.ref); // the task and its comments
  return tasks.size;
}

// ---- Comments: anyone on the team can comment; authors and mentors can delete. ----

const comments = (taskId: string) => col("tasks").doc(taskId).collection("comments");

export async function listComments(_actor: Actor, taskId: string): Promise<TaskComment[]> {
  const snap = await comments(taskId).orderBy("createdAt").get();
  return snap.docs.map((d) => ({
    id: d.id,
    taskId,
    authorId: String(d.get("authorId") ?? ""),
    body: String(d.get("body") ?? ""),
    createdAt: d.get("createdAt")?.toMillis?.() ?? 0,
    edited: d.get("editedAt") != null,
  }));
}

export async function addComment(actor: Actor, taskId: string, raw: unknown): Promise<void> {
  assertCan(actor.role, "comment:write", actor.admin);
  const { body } = parse(commentInput, raw);
  const task = col("tasks").doc(taskId);
  const mentioned = mentionedUsers(body);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(task);
    if (!snap.exists) throw new NotFoundError("Task");
    const notify = await notifyMentioned(tx, actor, mentioned, { kind: "task", taskId, taskTitle: String(snap.get("title") ?? "") });
    notify();
    tx.set(comments(taskId).doc(), { authorId: actor.uid, body, createdAt: now() });
    // The count wakes open cards through live updates; updatedAt stays for real edits.
    tx.update(task, { commentCount: FieldValue.increment(1) });
  });
  discordMentioned(actor, taskId, mentioned);
}

/** Only the author edits their own comment; mentors can delete but not rewrite. */
export async function editComment(actor: Actor, taskId: string, commentId: string, raw: unknown): Promise<void> {
  const { body } = parse(commentInput, raw);
  const ref = comments(taskId).doc(commentId);
  const snap = await ref.get();
  if (!snap.exists) throw new NotFoundError("Comment");
  if (snap.get("authorId") !== actor.uid) throw new ForbiddenError("You can only edit your own comments.");
  await ref.update({ body, editedAt: now() });
}

export async function deleteComment(actor: Actor, taskId: string, commentId: string): Promise<void> {
  const ref = comments(taskId).doc(commentId);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new NotFoundError("Comment");
    if (snap.get("authorId") !== actor.uid && !can(actor.role, "comment:moderate", actor.admin)) {
      throw new ForbiddenError("Only the author or a mentor can delete this comment.");
    }
    tx.delete(ref);
    tx.update(col("tasks").doc(taskId), { commentCount: FieldValue.increment(-1) });
  });
}

// ---- Checklists: executives shape them; anyone who can join a card can tick items off. ----

export async function updateChecklist(actor: Actor, taskId: string, raw: unknown): Promise<void> {
  const op = parse(checklistOp, raw);
  assertCan(actor.role, op.op === "toggleItem" ? "task:join" : "task:write", actor.admin);
  const ref = col("tasks").doc(taskId);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new NotFoundError("Task");
    const lists = toTask(snap).checklists;
    const full =
      (op.op === "addList" && lists.length >= CHECKLIST_LIMITS.lists) ||
      (op.op === "addItem" && (lists.find((l) => l.id === op.listId)?.items.length ?? 0) >= CHECKLIST_LIMITS.items);
    if (full) throw new ValidationError(`A card can have ${CHECKLIST_LIMITS.lists} checklists of ${CHECKLIST_LIMITS.items} items`, {});
    tx.update(ref, { checklists: applyChecklistOp(lists, op), updatedBy: actor.uid, updatedAt: now() });
  });
}

// ---- Attachments: links, with Google Drive and Docs links recognised. ----

const MAX_ATTACHMENTS = 20;

export function attachmentKind(url: string): Attachment["kind"] {
  const host = new URL(url).hostname;
  return host === "drive.google.com" || host === "docs.google.com" ? "drive" : "link";
}

export async function addAttachment(actor: Actor, taskId: string, raw: unknown): Promise<void> {
  assertCan(actor.role, "task:write", actor.admin);
  const { url, title } = parse(attachmentInput, raw);
  const ref = col("tasks").doc(taskId);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new NotFoundError("Task");
    const list = toTask(snap).attachments;
    if (list.length >= MAX_ATTACHMENTS) throw new ValidationError(`A task can have up to ${MAX_ATTACHMENTS} attachments`, {});
    const attachment: Attachment = {
      id: ref.collection("_").doc().id,
      url,
      title: title || new URL(url).hostname.replace(/^www\./, ""),
      kind: attachmentKind(url),
      addedBy: actor.uid,
      addedAt: Date.now(),
    };
    tx.update(ref, { attachments: [...list, attachment], updatedBy: actor.uid, updatedAt: now() });
  });
}

export async function removeAttachment(actor: Actor, taskId: string, attachmentId: string): Promise<void> {
  assertCan(actor.role, "task:write", actor.admin);
  const ref = col("tasks").doc(taskId);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new NotFoundError("Task");
    const list = toTask(snap).attachments;
    tx.update(ref, { attachments: list.filter((a) => a.id !== attachmentId), updatedBy: actor.uid, updatedAt: now() });
  });
}
