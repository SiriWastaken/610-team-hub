import { addDays } from "./dates";
import type { DateString, Project, Task } from "./domain";
import { isOverdue } from "./task-filters";

export interface ProjectProgress {
  project: Project;
  total: number;
  completed: number;
  overdue: number;
  nextDue: DateString | null;
}

/** Everything on the Home page, derived from real task data only. */
export function buildOverview(tasks: Task[], projects: Project[], today: DateString, me: string) {
  const open = tasks.filter((t) => t.status !== "completed");
  const soon = addDays(today, 7);
  const byDue = (a: Task, b: Task) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"); // undated last
  const progress: ProjectProgress[] = projects
    .filter((p) => !p.archived)
    .map((project) => {
      const list = tasks.filter((t) => t.projectId === project.id);
      const nextDue = list.filter((t) => t.status !== "completed" && t.dueDate).map((t) => t.dueDate as string).sort()[0] ?? null;
      return {
        project,
        total: list.length,
        completed: list.filter((t) => t.status === "completed").length,
        overdue: list.filter((t) => isOverdue(t, today)).length,
        nextDue,
      };
    })
    .sort((a, b) => (a.nextDue ?? "9999").localeCompare(b.nextDue ?? "9999"));

  return {
    overdue: open.filter((t) => isOverdue(t, today)).sort(byDue),
    dueSoon: open.filter((t) => t.dueDate && t.dueDate >= today && t.dueDate <= soon).sort(byDue),
    mine: open.filter((t) => t.assigneeIds.includes(me)).sort(byDue),
    blocked: open.filter((t) => t.status === "blocked"),
    openCount: open.length,
    progress,
  };
}
