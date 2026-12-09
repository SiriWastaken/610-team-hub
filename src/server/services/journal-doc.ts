import "server-only";
import * as Y from "yjs";
import type { Actor, JournalEntry } from "@/lib/domain";
import { markdownToUpdate } from "@/features/journal/seed";
import { normalizeMarkdown } from "@/features/journal/schema";
import { mentionedUsers } from "@/lib/mentions";
import { assertCan, canSee } from "@/lib/permissions";
import { journalBody, parse } from "@/lib/validation";
import { col, toJournal } from "../collections";
import { db } from "../firebase-admin";
import { NotFoundError, now } from "./common";
import { notifyMentioned } from "./notifications";

/**
 * Live editing keeps each entry as a Yjs document stored as small updates in journal/{id}/ydoc.
 * Browsers read and write them directly (see firestore.rules); the server only seeds, compacts and keeps
 * the entry's `body` Markdown copy, which the list, search and mentions use.
 */
const updates = (entryId: string) => col("journal").doc(entryId).collection("ydoc");

async function visibleEntry(actor: Actor, entryId: string): Promise<JournalEntry> {
  const snap = await col("journal").doc(entryId).get();
  const entry = snap.exists ? toJournal(snap) : null;
  if (!entry || !canSee(actor.role, entry.visibleTo, actor.admin)) throw new NotFoundError("Journal entry");
  return entry;
}

/** Before first live use, an older entry's text becomes the shared document. Safe to call at once from several browsers. */
export async function ensureJournalDoc(actor: Actor, entryId: string): Promise<void> {
  const entry = await visibleEntry(actor, entryId);
  if (!entry.body.trim() || !(await updates(entryId).limit(1).get()).empty) return;
  // A fixed id means only one of several simultaneous seeders can create it.
  await updates(entryId)
    .doc("seed")
    .create({ u: Buffer.from(markdownToUpdate(entry.body)), by: "", at: now() })
    .catch((e: { code?: number }) => {
      if (e.code !== 6) throw e; // 6: already exists
    });
}

/** Merges the many small updates of a busy entry into one, so opening it stays fast. */
export async function compactJournalDoc(actor: Actor, entryId: string): Promise<void> {
  assertCan(actor.role, "journal:write", actor.admin);
  await visibleEntry(actor, entryId);
  const snap = await updates(entryId).get();
  if (snap.size < 2) return;
  const doc = new Y.Doc();
  for (const d of snap.docs) Y.applyUpdate(doc, d.get("u"));
  const batch = db().batch();
  batch.create(updates(entryId).doc(), { u: Buffer.from(Y.encodeStateAsUpdate(doc)), by: "", at: now() });
  // Updates written after the read above are not in this list, so they are kept.
  for (const d of snap.docs) batch.delete(d.ref);
  await batch.commit();
}

/** The entry's Markdown copy, sent by the editor every few seconds. Tells newly @mentioned people. */
export async function updateJournalBody(actor: Actor, entryId: string, raw: unknown): Promise<void> {
  assertCan(actor.role, "journal:write", actor.admin);
  const body = normalizeMarkdown(parse(journalBody, raw));
  const ref = col("journal").doc(entryId);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new NotFoundError("Journal entry");
    const entry = toJournal(snap);
    if (!canSee(actor.role, entry.visibleTo, actor.admin)) throw new NotFoundError("Journal entry");
    if (entry.body === body) return;
    const before = new Set(mentionedUsers(entry.body));
    const added = mentionedUsers(body).filter((uid) => !before.has(uid));
    const notify = await notifyMentioned(tx, actor, added, { kind: "journal", entryId, entryTitle: entry.title }, entry.visibleTo);
    tx.update(ref, { body, updatedBy: actor.uid, updatedAt: now() });
    notify();
  });
}
