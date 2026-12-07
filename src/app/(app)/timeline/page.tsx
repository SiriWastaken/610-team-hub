import { ChartGantt } from "lucide-react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/shell/page-header";
import { NewTaskButton } from "@/features/tasks/new-task-button";
import { TimelineView } from "@/features/timeline/timeline-view";
import { can } from "@/lib/permissions";
import { getTimelineSettings } from "@/server/queries";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Timeline" };

export default async function TimelinePage() {
  const { actor } = await requireUser();
  const settings = await getTimelineSettings(actor);
  return (
    <>
      <PageHeader title="Timeline" icon={<ChartGantt />}>
        {can(actor.role, "task:create", actor.admin) && <NewTaskButton />}
      </PageHeader>
      <TimelineView criticalPath={settings.criticalPath} />
    </>
  );
}
