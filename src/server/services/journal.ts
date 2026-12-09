import "server-only";
import type { Actor, JournalEntry } from "@/lib/domain";
import { normalizeMarkdown } from "@/features/journal/schema";
import { mentionedUsers } from "@/lib/mentions";
import { mergeField, mergeText } from "@/lib/merge";
import { assertCan, canSee, ForbiddenError } from "@/lib/permissions";
import { journalInput, journalMoveInput, journalUpdate, parse } from "@/lib/validation";
import { col, toJournal } from "../collections";
import { db } from "../firebase-admin";
import { NotFoundError, now } from "./common";
import { notifyMentioned } from "./notifications";

type Stored = Pick<JournalEntry, "date" | "title" | "body" | "folder" | "visibleTo" | "updatedAt">;

/** No one can hide an entry from themselves. */
function assertCanRestrict(actor: Actor, visibleTo: JournalEntry["visibleTo"]) {
  if (!canSee(actor.role, visibleTo, actor.admin)) throw new ForbiddenError("You can only limit an entry to people at your level or above it.");
}

export async function createJournalEntry(actor: Actor, raw: unknown): Promise<JournalEntry> {
  assertCan(actor.role, "journal:write", actor.admin);
  const input = parse(journalInput, raw);
  assertCanRestrict(actor, input.visibleTo);
  const ref = col("journal").doc();
  await ref.set({ ...input, authorId: actor.uid, updatedBy: actor.uid, createdAt: now(), updatedAt: now() });
  return toJournal(await ref.get());
}

/**
 * Called by the editor's autosave. If someone else saved since `base`, their edits are merged with these
 * inside a transaction, so neither person's writing is lost. Returns what was stored.
 */
export async function updateJournalEntry(actor: Actor, entryId: string, raw: unknown): Promise<Stored> {
  assertCan(actor.role, "journal:write", actor.admin);
  const { base, ...mine } = parse(journalUpdate, raw);
  const ref = col("journal").doc(entryId);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new NotFoundError("Journal entry");
    const stored = toJournal(snap);
    const theirs = { ...stored, body: normalizeMarkdown(stored.body) };
    if (!canSee(actor.role, theirs.visibleTo, actor.admin)) throw new NotFoundError("Journal entry");
    const from = base ?? theirs;
    const visibleTo = mergeField(from.visibleTo, mine.visibleTo, theirs.visibleTo);
    assertCanRestrict(actor, visibleTo);
    const title = mergeField(from.title, mine.title, theirs.title);
    const body = mergeText(normalizeMarkdown(from.body), normalizeMarkdown(mine.body), theirs.body);
    // Newly @mentioned people who can read the entry get told about it.
    const before = new Set(mentionedUsers(theirs.body));
    const added = mentionedUsers(body).filter((uid) => !before.has(uid));
    const notify = await notifyMentioned(tx, actor, added, { kind: "journal", entryId, entryTitle: title }, visibleTo);
    tx.update(ref, {
      date: mergeField(from.date, mine.date, theirs.date),
      title,
      folder: mergeField(from.folder, mine.folder, theirs.folder),
      visibleTo,
      body,
      updatedBy: actor.uid,
      updatedAt: now(),
    });
    notify();
  });
  const { date, title, body, folder, visibleTo, updatedAt } = toJournal(await ref.get());
  return { date, title, body, folder, visibleTo, updatedAt };
}

/** Puts entries in a folder ("" takes them out). Entries this person cannot see are left alone. */
export async function moveJournalEntries(actor: Actor, raw: unknown): Promise<void> {
  assertCan(actor.role, "journal:write", actor.admin);
  const { ids, folder } = parse(journalMoveInput, raw);
  const snaps = await db().getAll(...ids.map((id) => col("journal").doc(id)));
  const batch = db().batch();
  for (const s of snaps) if (s.exists && canSee(actor.role, toJournal(s).visibleTo, actor.admin)) batch.update(s.ref, { folder });
  await batch.commit();
}

export async function deleteJournalEntry(actor: Actor, entryId: string): Promise<void> {
  assertCan(actor.role, "journal:write", actor.admin);
  const ref = col("journal").doc(entryId);
  const snap = await ref.get();
  if (!snap.exists || !canSee(actor.role, toJournal(snap).visibleTo, actor.admin)) throw new NotFoundError("Journal entry");
  await db().recursiveDelete(ref); // the entry and its live document updates
}
