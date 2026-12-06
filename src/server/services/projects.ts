import "server-only";
import type { Actor, Project } from "@/lib/domain";
import { assertCan } from "@/lib/permissions";
import { parse, projectInput, ValidationError } from "@/lib/validation";
import { col, toProject } from "../collections";
import { db } from "../firebase-admin";
import { audit, chunk, NotFoundError, now } from "./common";

async function assertSubteam(subteamId: string | null): Promise<void> {
  if (subteamId && !(await col("subteams").doc(subteamId).get()).exists) {
    throw new ValidationError("That subteam no longer exists", { subteamId: "This subteam no longer exists" });
  }
}

export async function createProject(actor: Actor, raw: unknown): Promise<Project> {
  assertCan(actor.role, "project:write", actor.admin);
  const input = parse(projectInput, raw);
  await assertSubteam(input.subteamId);
  const ref = col("projects").doc();
  await ref.set({ ...input, archived: false, createdBy: actor.uid, createdAt: now(), updatedAt: now() });
  return toProject(await ref.get());
}

export async function updateProject(actor: Actor, projectId: string, raw: unknown): Promise<void> {
  assertCan(actor.role, "project:write", actor.admin);
  const input = parse(projectInput, raw);
  await assertSubteam(input.subteamId);
  const ref = col("projects").doc(projectId);
  if (!(await ref.get()).exists) throw new NotFoundError("Project");
  await ref.update({ ...input, updatedAt: now() });
}

export async function setProjectArchived(actor: Actor, projectId: string, archived: boolean): Promise<void> {
  assertCan(actor.role, "project:write", actor.admin);
  const ref = col("projects").doc(projectId);
  if (!(await ref.get()).exists) throw new NotFoundError("Project");
  await ref.update({ archived, updatedAt: now() });
}

/** Deletes the project and detaches its tasks. Tasks themselves are kept. */
export async function deleteProject(actor: Actor, projectId: string): Promise<void> {
  assertCan(actor.role, "project:write", actor.admin);
  const ref = col("projects").doc(projectId);
  const snap = await ref.get();
  if (!snap.exists) throw new NotFoundError("Project");
  const tasks = await col("tasks").where("projectId", "==", projectId).select().get();
  const groups = chunk(tasks.docs);
  for (const group of groups) {
    const batch = db().batch();
    for (const t of group) batch.update(t.ref, { projectId: null, updatedAt: now() });
    await batch.commit();
  }
  const batch = db().batch();
  batch.delete(ref);
  audit(batch, actor, "project.delete", "project", projectId, `Deleted project "${snap.get("name")}"`);
  await batch.commit();
}
