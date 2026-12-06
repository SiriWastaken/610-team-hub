import "server-only";
import type { Actor, JournalEntry } from "@/lib/domain";
import { assertCan } from "@/lib/permissions";
import { mergeField, mergeText } from "@/lib/merge";
import { journalInput, journalUpdate, parse } from "@/lib/validation";
import { col, toJournal } from "../collections";
import { db } from "../firebase-admin";
import { NotFoundError, now } from "./common";

export async function createJournalEntry(actor: Actor, raw: unknown): Promise<JournalEntry> {
  assertCan(actor.role, "journal:write", actor.admin);
  const input = parse(journalInput, raw);
  const ref = col("journal").doc();
  await ref.set({ ...input, authorId: actor.uid, updatedBy: actor.uid, createdAt: now(), updatedAt: now() });
  return toJournal(await ref.get());
}

/**
 * Called by the editor's autosave. If someone else saved since `base`, their edits are merged with these
 * inside a transaction, so neither person's writing is lost. Returns what was stored.
 */
export async function updateJournalEntry(
  actor: Actor,
  entryId: string,
  raw: unknown,
): Promise<Pick<JournalEntry, "date" | "title" | "body" | "updatedAt">> {
  assertCan(actor.role, "journal:write", actor.admin);
  const { base, ...mine } = parse(journalUpdate, raw);
  const ref = col("journal").doc(entryId);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new NotFoundError("Journal entry");
    const theirs = toJournal(snap);
    const from = base ?? theirs;
    tx.update(ref, {
      date: mergeField(from.date, mine.date, theirs.date),
      title: mergeField(from.title, mine.title, theirs.title),
      body: mergeText(from.body, mine.body, theirs.body),
      updatedBy: actor.uid,
      updatedAt: now(),
    });
  });
  const { date, title, body, updatedAt } = toJournal(await ref.get());
  return { date, title, body, updatedAt };
}

export async function deleteJournalEntry(actor: Actor, entryId: string): Promise<void> {
  assertCan(actor.role, "journal:write", actor.admin);
  const ref = col("journal").doc(entryId);
  if (!(await ref.get()).exists) throw new NotFoundError("Journal entry");
  await ref.delete();
}
