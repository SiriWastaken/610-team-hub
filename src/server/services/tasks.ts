import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import type { Actor, Task, TaskStatus } from "@/lib/domain";
import { assertCan } from "@/lib/permissions";
import { parse, taskInput, taskStatusInput, ValidationError, type TaskInput } from "@/lib/validation";
import { col, toTask } from "../collections";
import { db } from "../firebase-admin";
import { audit, chunk, NotFoundError, now } from "./common";

/** Check that every referenced document exists, so a task can never point at nothing. */
async function assertReferences(input: TaskInput, selfId?: string): Promise<void> {
  if (selfId && input.dependsOn.includes(selfId)) {
    throw new ValidationError("A task cannot depend on itself", { dependsOn: "A task cannot depend on itself" });
  }
  const refs = [
    col("subteams").doc(input.subteamId),
    ...(input.projectId ? [col("projects").doc(input.projectId)] : []),
    ...(input.assigneeId ? [col("users").doc(input.assigneeId)] : []),
    ...input.dependsOn.map((id) => col("tasks").doc(id)),
  ];
  const snaps = await db().getAll(...refs);
  const missing = snaps.find((s) => !s.exists);
  if (!missing) return;
  const field = {
    subteams: "subteamId",
    projects: "projectId",
    users: "assigneeId",
    tasks: "dependsOn",
  }[missing.ref.parent.id] ?? "form";
  throw new ValidationError("A linked item no longer exists", { [field]: "This item no longer exists" });
}

function statusFields(status: TaskStatus, previous?: TaskStatus) {
  if (status === previous) return {};
  return { completedAt: status === "completed" ? now() : null };
}

export async function createTask(actor: Actor, raw: unknown): Promise<Task> {
  assertCan(actor.role, "task:write");
  const input = parse(taskInput, raw);
  await assertReferences(input);
  const ref = col("tasks").doc();
  await ref.set({
    ...input,
    // New tasks go to the end of their column unless the board placed them.
    order: input.order ?? Date.now(),
    createdBy: actor.uid,
    updatedBy: actor.uid,
    createdAt: now(),
    updatedAt: now(),
    completedAt: input.status === "completed" ? now() : null,
  });
  return toTask(await ref.get());
}

export async function updateTask(actor: Actor, taskId: string, raw: unknown): Promise<Task> {
  assertCan(actor.role, "task:write");
  const input = parse(taskInput, raw);
  await assertReferences(input, taskId);
  const ref = col("tasks").doc(taskId);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new NotFoundError("Task");
    const { order, ...rest } = input;
    tx.update(ref, {
      ...rest,
      ...(order === undefined ? {} : { order }),
      ...statusFields(input.status, snap.get("status")),
      updatedBy: actor.uid,
      updatedAt: now(),
    });
  });
  return toTask(await ref.get());
}

export async function setTaskStatus(actor: Actor, raw: unknown): Promise<void> {
  assertCan(actor.role, "task:write");
  const { taskId, status, order } = parse(taskStatusInput, raw);
  const ref = col("tasks").doc(taskId);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new NotFoundError("Task");
    tx.update(ref, { status, ...(order === undefined ? {} : { order }), ...statusFields(status, snap.get("status")), updatedBy: actor.uid, updatedAt: now() });
  });
}

export async function deleteTask(actor: Actor, taskId: string): Promise<void> {
  assertCan(actor.role, "task:write");
  const ref = col("tasks").doc(taskId);
  const snap = await ref.get();
  if (!snap.exists) throw new NotFoundError("Task");
  const dependents = await col("tasks").where("dependsOn", "array-contains", taskId).get();
  const batch = db().batch();
  batch.delete(ref);
  for (const d of dependents.docs) batch.update(d.ref, { dependsOn: FieldValue.arrayRemove(taskId) });
  audit(batch, actor, "task.delete", "task", taskId, `Deleted task "${snap.get("title")}"`);
  await batch.commit();
}

/** Used when a subteam is deleted: removes all of its tasks in chunks. */
export async function deleteTasksForSubteam(subteamId: string): Promise<number> {
  const tasks = await col("tasks").where("subteamId", "==", subteamId).select().get();
  for (const group of chunk(tasks.docs)) {
    const batch = db().batch();
    for (const d of group) batch.delete(d.ref);
    await batch.commit();
  }
  return tasks.size;
}
