import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { EmptyState } from "@/components/ui/misc";
import { NewEntryButton } from "@/features/journal/new-entry-button";
import { can } from "@/lib/permissions";
import { listJournalEntries } from "@/server/queries";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Journal" };

export default async function JournalIndex() {
  const { actor } = await requireUser();
  const entries = await listJournalEntries(actor);
  if (entries[0]) redirect(`/journal/${entries[0].id}`);
  return (
    <div className="mx-auto max-w-2xl px-5 py-10">
      <EmptyState
        title="No journal entries yet"
        body="Use the journal for daily build notes, meeting notes, and decisions. Entries are dated and saved automatically as you write."
        action={can(actor.role, "journal:write", actor.admin) && <NewEntryButton variant="primary" />}
      />
    </div>
  );
}
