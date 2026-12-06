import "server-only";
import type { Actor, JournalEntry } from "@/lib/domain";
import { assertCan } from "@/lib/permissions";
import { journalInput, parse } from "@/lib/validation";
import { col, toJournal } from "../collections";
import { NotFoundError, now } from "./common";

export async function createJournalEntry(actor: Actor, raw: unknown): Promise<JournalEntry> {
  assertCan(actor.role, "journal:write", actor.admin);
  const input = parse(journalInput, raw);
  const ref = col("journal").doc();
  await ref.set({ ...input, authorId: actor.uid, updatedBy: actor.uid, createdAt: now(), updatedAt: now() });
  return toJournal(await ref.get());
}

/** Called by the editor's autosave, so it returns the server's updatedAt for the "Saved" indicator. */
export async function updateJournalEntry(actor: Actor, entryId: string, raw: unknown): Promise<number> {
  assertCan(actor.role, "journal:write", actor.admin);
  const input = parse(journalInput, raw);
  const ref = col("journal").doc(entryId);
  if (!(await ref.get()).exists) throw new NotFoundError("Journal entry");
  await ref.update({ ...input, updatedBy: actor.uid, updatedAt: now() });
  return toJournal(await ref.get()).updatedAt;
}

export async function deleteJournalEntry(actor: Actor, entryId: string): Promise<void> {
  assertCan(actor.role, "journal:write", actor.admin);
  const ref = col("journal").doc(entryId);
  if (!(await ref.get()).exists) throw new NotFoundError("Journal entry");
  await ref.delete();
}
