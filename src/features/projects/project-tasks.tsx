"use client";

import { ChartGantt, FolderKanban } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shell/page-header";
import { useCan, useWorkspace } from "@/components/shell/workspace";
import { buttonClass } from "@/components/ui/button";
import { EmptyState, SectionHeading } from "@/components/ui/misc";
import { STATUS_LABELS, TASK_STATUSES } from "@/lib/domain";
import { NewTaskButton } from "@/features/tasks/new-task-button";
import { TaskRow } from "@/features/tasks/task-row";

/** One project's tasks from every subteam, grouped by status. */
export function ProjectTasks({ projectId }: { projectId: string }) {
  const ws = useWorkspace();
  const canCreate = useCan("task:create");
  const project = ws.lookup.project(projectId);
  if (!project) notFound();
  const tasks = ws.tasks.filter((t) => t.projectId === project.id);

  return (
    <>
      <PageHeader title={project.name} icon={<FolderKanban />} meta={project.description}>
        <Link href={`/timeline?project=${project.id}`} className={buttonClass("ghost", "sm")}>
          <ChartGantt />
          Timeline
        </Link>
        {canCreate && <NewTaskButton defaults={{ projectId: project.id, subteamId: project.subteamId ?? undefined }} />}
      </PageHeader>
      <div className="mx-auto w-full max-w-4xl py-6">
        {tasks.length === 0 ? (
          <EmptyState className="px-3 md:px-5" title="No tasks in this project yet" body="Add one with the button above, or set this project on an existing task." />
        ) : (
          TASK_STATUSES.map((status) => {
            const list = tasks.filter((t) => t.status === status);
            if (list.length === 0) return null;
            return (
              <section key={status} className="mb-6">
                <div className="px-3 md:px-5">
                  <SectionHeading>
                    {STATUS_LABELS[status]} · {list.length}
                  </SectionHeading>
                </div>
                <ul className="border-y border-line">
                  {list.map((t) => (
                    <TaskRow key={t.id} task={t} showSubteam />
                  ))}
                </ul>
              </section>
            );
          })
        )}
      </div>
    </>
  );
}
