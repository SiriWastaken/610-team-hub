import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { JournalEditor } from "@/features/journal/journal-editor";
import { can } from "@/lib/permissions";
import { getJournalEntry, listJournalEntries, listUsers } from "@/server/queries";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Journal" };

export default async function JournalEntryPage({ params }: PageProps<"/journal/[entryId]">) {
  const { actor } = await requireUser();
  const entry = await getJournalEntry(actor, (await params).entryId);
  if (!entry) notFound();
  const [users, entries] = await Promise.all([listUsers(actor), listJournalEntries(actor)]);
  const name = (uid: string) => users.find((u) => u.uid === uid)?.displayName ?? "a former member";
  return (
    <JournalEditor
      key={entry.id}
      entry={entry}
      author={name(entry.authorId)}
      editedBy={entry.updatedBy && entry.updatedBy !== entry.authorId ? name(entry.updatedBy) : null}
      canEdit={can(actor.role, "journal:write", actor.admin)}
      folders={[...new Set(entries.map((e) => e.folder).filter(Boolean))].sort()}
    />
  );
}
