import { ChartGantt } from "lucide-react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/shell/page-header";
import { NewTaskButton } from "@/features/tasks/new-task-button";
import { TimelineView } from "@/features/timeline/timeline-view";
import { can } from "@/lib/permissions";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Timeline" };

export default async function TimelinePage({ searchParams }: PageProps<"/timeline">) {
  const { actor } = await requireUser();
  const { project } = await searchParams;
  return (
    <>
      <PageHeader title="Timeline" icon={<ChartGantt />}>
        {can(actor.role, "task:create", actor.admin) && <NewTaskButton />}
      </PageHeader>
      <TimelineView initialProject={typeof project === "string" ? project : null} />
    </>
  );
}
