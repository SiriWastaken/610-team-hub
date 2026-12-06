import "server-only";
import type { Actor } from "@/lib/domain";
import { idInput, parse } from "@/lib/validation";
import { col } from "../collections";
import { db } from "../firebase-admin";

/** Opening an entry clears this person's mentions in it. Only ever touches their own. */
export async function markMentionsRead(actor: Actor, rawEntryId: unknown): Promise<void> {
  const entryId = parse(idInput, rawEntryId);
  const snap = await col("notifications").where("uid", "==", actor.uid).where("entryId", "==", entryId).where("read", "==", false).get();
  if (snap.empty) return;
  const batch = db().batch();
  for (const d of snap.docs) batch.update(d.ref, { read: true });
  await batch.commit();
}
