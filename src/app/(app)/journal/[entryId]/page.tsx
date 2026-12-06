import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { JournalEditor } from "@/features/journal/journal-editor";
import { can } from "@/lib/permissions";
import { getJournalEntry, listUsers } from "@/server/queries";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Journal" };

export default async function JournalEntryPage({ params }: PageProps<"/journal/[entryId]">) {
  const { actor } = await requireUser();
  const entry = await getJournalEntry(actor, (await params).entryId);
  if (!entry) notFound();
  const users = await listUsers(actor);
  const author = users.find((u) => u.uid === entry.authorId)?.displayName ?? "a former member";
  return <JournalEditor key={entry.id} entry={entry} author={author} canEdit={can(actor.role, "journal:write", actor.admin)} />;
}
