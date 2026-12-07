import "server-only";
import type { Transaction } from "firebase-admin/firestore";
import type { Actor, Role } from "@/lib/domain";
import { canSee } from "@/lib/permissions";
import { idInput, parse } from "@/lib/validation";
import { col, toUser } from "../collections";
import { db } from "../firebase-admin";
import { now } from "./common";

type Target = { kind: "journal"; entryId: string; entryTitle: string } | { kind: "task"; taskId: string; taskTitle: string };

/**
 * Tells the people mentioned, inside the caller's transaction. It reads, so call it before the
 * transaction's first write. Skips the writer, disabled accounts and anyone below `audience`.
 */
export async function notifyMentioned(tx: Transaction, actor: Actor, uids: string[], target: Target, audience: Role = "member") {
  const others = uids.filter((uid) => uid !== actor.uid);
  if (others.length === 0) return () => {};
  const people = (await tx.getAll(...others.map((uid) => col("users").doc(uid)))).filter((s) => s.exists).map(toUser);
  return () => {
    for (const p of people.filter((p) => !p.disabled && canSee(p.role, audience)))
      tx.create(col("notifications").doc(), { uid: p.uid, ...target, byName: actor.displayName, read: false, createdAt: now() });
  };
}

/** Opening an entry or a card clears this person's mentions in it. Only ever touches their own. */
export async function markMentionsRead(actor: Actor, rawId: unknown, field: "entryId" | "taskId" = "entryId"): Promise<void> {
  const id = parse(idInput, rawId);
  const snap = await col("notifications").where("uid", "==", actor.uid).where(field, "==", id).where("read", "==", false).get();
  if (snap.empty) return;
  const batch = db().batch();
  for (const d of snap.docs) batch.update(d.ref, { read: true });
  await batch.commit();
}

export async function markAllMentionsRead(actor: Actor): Promise<void> {
  const snap = await col("notifications").where("uid", "==", actor.uid).where("read", "==", false).get();
  const batch = db().batch();
  for (const d of snap.docs) batch.update(d.ref, { read: true });
  await batch.commit();
}
