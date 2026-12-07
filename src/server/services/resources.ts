import "server-only";
import type { Transaction } from "firebase-admin/firestore";
import type { Actor, Resource, ResourceKind } from "@/lib/domain";
import { assertCan } from "@/lib/permissions";
import { idInput, parse, resourceInput, ValidationError } from "@/lib/validation";
import { col, toResource } from "../collections";
import { db } from "../firebase-admin";
import { audit, NotFoundError, now } from "./common";

/** Two active robots with the same name would be impossible to tell apart on the agenda. */
async function assertNameFree(tx: Transaction, kind: ResourceKind, name: string, selfId?: string): Promise<Resource[]> {
  const all = (await tx.get(col("resources").where("kind", "==", kind))).docs.map(toResource);
  if (all.some((r) => r.id !== selfId && !r.archived && r.name.toLowerCase() === name.toLowerCase())) {
    throw new ValidationError("That name is taken", { name: `There is already a ${kind} called ${name}` });
  }
  return all;
}

export async function createResource(actor: Actor, raw: unknown): Promise<Resource> {
  assertCan(actor.role, "resource:manage", actor.admin);
  const input = parse(resourceInput, raw);
  const ref = col("resources").doc();
  await db().runTransaction(async (tx) => {
    const all = await assertNameFree(tx, input.kind, input.name);
    const order = Math.max(0, ...all.map((r) => r.order)) + 1;
    tx.set(ref, { ...input, archived: false, order, createdAt: now(), updatedAt: now() });
    audit(tx, actor, "resource.create", "resource", ref.id, `Added ${input.kind} "${input.name}"`);
  });
  return toResource(await ref.get());
}

export async function renameResource(actor: Actor, resourceId: string, rawName: unknown): Promise<void> {
  assertCan(actor.role, "resource:manage", actor.admin);
  const id = parse(idInput, resourceId);
  const ref = col("resources").doc(id);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new NotFoundError("Robot");
    const current = toResource(snap);
    const { name } = parse(resourceInput, { name: rawName, kind: current.kind });
    await assertNameFree(tx, current.kind, name, id);
    tx.update(ref, { name, updatedAt: now() });
  });
}

/** Retiring keeps past and planned reservations visible, but the resource can no longer be newly booked. */
export async function setResourceArchived(actor: Actor, resourceId: string, archived: boolean): Promise<void> {
  assertCan(actor.role, "resource:manage", actor.admin);
  const ref = col("resources").doc(parse(idInput, resourceId));
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new NotFoundError("Robot");
    const current = toResource(snap);
    if (!archived) await assertNameFree(tx, current.kind, current.name, ref.id);
    tx.update(ref, { archived, updatedAt: now() });
    audit(tx, actor, archived ? "resource.archive" : "resource.restore", "resource", ref.id, `${archived ? "Retired" : "Restored"} "${current.name}"`);
  });
}
