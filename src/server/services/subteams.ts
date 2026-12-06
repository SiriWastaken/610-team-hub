import "server-only";
import type { Actor, Subteam } from "@/lib/domain";
import { assertCan } from "@/lib/permissions";
import { parse, subteamInput, ValidationError } from "@/lib/validation";
import { col, toSubteam } from "../collections";
import { db } from "../firebase-admin";
import { audit, chunk, ConflictError, NotFoundError, now } from "./common";
import { deleteTasksForSubteam } from "./tasks";

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export async function createSubteam(actor: Actor, raw: unknown): Promise<Subteam> {
  assertCan(actor.role, "subteam:manage", actor.admin);
  const input = parse(subteamInput, raw);
  const id = slugify(input.name);
  if (!id) throw new ValidationError("Use letters or numbers in the name", { name: "Use letters or numbers in the name" });
  const ref = col("subteams").doc(id);
  const count = (await col("subteams").count().get()).data().count;
  await db().runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) throw new ConflictError(`A subteam named "${input.name}" already exists.`);
    tx.create(ref, { ...input, order: count, createdAt: now(), updatedAt: now() });
    audit(tx, actor, "subteam.create", "subteam", id, `Created subteam "${input.name}"`);
  });
  return toSubteam(await ref.get());
}

export async function updateSubteam(actor: Actor, subteamId: string, raw: unknown): Promise<void> {
  assertCan(actor.role, "subteam:manage", actor.admin);
  const input = parse(subteamInput, raw);
  const ref = col("subteams").doc(subteamId);
  await db().runTransaction(async (tx) => {
    if (!(await tx.get(ref)).exists) throw new NotFoundError("Subteam");
    tx.update(ref, { ...input, updatedAt: now() });
    audit(tx, actor, "subteam.update", "subteam", subteamId, `Updated subteam "${input.name}"`);
  });
}

/**
 * Destructive: removes the subteam and every task on its board. Mentor only, and the caller must
 * retype the subteam's name, so the action cannot be triggered by a stray click or a forged request.
 */
export async function deleteSubteam(actor: Actor, subteamId: string, confirmName: string): Promise<void> {
  assertCan(actor.role, "subteam:delete", actor.admin);
  const ref = col("subteams").doc(subteamId);
  const snap = await ref.get();
  if (!snap.exists) throw new NotFoundError("Subteam");
  const name: string = snap.get("name");
  if (confirmName.trim() !== name) {
    throw new ValidationError("Type the subteam name exactly to confirm", { confirmName: "Name does not match" });
  }
  const removed = await deleteTasksForSubteam(subteamId);
  const [projects, events] = await Promise.all([
    col("projects").where("subteamId", "==", subteamId).select().get(),
    col("events").where("subteamId", "==", subteamId).select().get(),
  ]);
  for (const group of chunk([...projects.docs, ...events.docs])) {
    const batch = db().batch();
    for (const d of group) batch.update(d.ref, { subteamId: null });
    await batch.commit();
  }
  const batch = db().batch();
  batch.delete(ref);
  audit(batch, actor, "subteam.delete", "subteam", subteamId, `Deleted subteam "${name}" and ${removed} tasks`);
  await batch.commit();
}
