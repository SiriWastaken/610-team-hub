import { NotebookPen } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { JournalList } from "@/features/journal/journal-list";
import { NewEntryButton } from "@/features/journal/new-entry-button";
import { can } from "@/lib/permissions";
import { listJournalEntries } from "@/server/queries";
import { requireUser } from "@/server/session";

export default async function JournalLayout({ children }: LayoutProps<"/journal">) {
  const { actor } = await requireUser();
  const entries = await listJournalEntries(actor);
  const canWrite = can(actor.role, "journal:write", actor.admin);
  return (
    <>
      <PageHeader title="Journal" icon={<NotebookPen />}>
        {canWrite && <NewEntryButton />}
      </PageHeader>
      <div className="flex min-h-0 flex-1">
        <JournalList entries={entries} canWrite={canWrite} />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </>
  );
}
