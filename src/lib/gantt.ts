import { addDays, diffDays } from "./dates";
import type { DateString, Project, Task } from "./domain";
import { isOverdue } from "./task-filters";

export interface GanttBar {
  task: Task;
  /** Day offsets from the range start, inclusive, clamped to the visible range. */
  start: number;
  end: number;
  clippedStart: boolean;
  clippedEnd: boolean;
  milestone: boolean;
  overdue: boolean;
  row: number;
}

export interface GanttGroup {
  id: string;
  name: string;
  bars: GanttBar[];
}

export interface GanttLayout {
  groups: GanttGroup[];
  dependencies: { from: GanttBar; to: GanttBar }[];
  unscheduled: number;
  outOfRange: number;
}

/**
 * Lays tasks out on a day grid. A task spans startDate..dueDate; with only one of them it is a one-day
 * milestone. Tasks without dates are counted as unscheduled rather than drawn at a fake position.
 */
export function buildGantt(tasks: Task[], projects: Project[], from: DateString, days: number, today: DateString): GanttLayout {
  const to = addDays(from, days - 1);
  let unscheduled = 0;
  let outOfRange = 0;
  const visible: { task: Task; s: DateString; e: DateString }[] = [];
  for (const task of tasks) {
    const s = task.startDate ?? task.dueDate;
    const e = task.dueDate ?? task.startDate;
    if (!s || !e) {
      unscheduled++;
      continue;
    }
    if (e < from || s > to) {
      outOfRange++;
      continue;
    }
    visible.push({ task, s, e });
  }
  visible.sort((a, b) => a.s.localeCompare(b.s) || a.e.localeCompare(b.e) || a.task.title.localeCompare(b.task.title));

  const projectName = new Map(projects.map((p) => [p.id, p.name]));
  const groups = new Map<string, GanttGroup>();
  for (const { task, s, e } of visible) {
    const key = task.projectId && projectName.has(task.projectId) ? task.projectId : "none";
    if (!groups.has(key)) groups.set(key, { id: key, name: key === "none" ? "No project" : (projectName.get(key) as string), bars: [] });
    const start = diffDays(from, s);
    const end = diffDays(from, e);
    (groups.get(key) as GanttGroup).bars.push({
      task,
      start: Math.max(0, start),
      end: Math.min(days - 1, end),
      clippedStart: start < 0,
      clippedEnd: end > days - 1,
      milestone: !task.startDate || task.startDate === task.dueDate,
      overdue: isOverdue(task, today),
      row: 0,
    });
  }
  // "No project" goes last; projects keep their earliest-task order.
  const ordered = [...groups.values()].sort((a, b) => Number(a.id === "none") - Number(b.id === "none"));
  let row = 0;
  for (const g of ordered) {
    row++; // group header row
    for (const bar of g.bars) bar.row = row++;
  }

  const byId = new Map(ordered.flatMap((g) => g.bars.map((b) => [b.task.id, b] as const)));
  const dependencies = ordered.flatMap((g) =>
    g.bars.flatMap((to) =>
      to.task.dependsOn.map((id) => byId.get(id)).filter((b): b is GanttBar => !!b).map((from) => ({ from, to })),
    ),
  );
  return { groups: ordered, dependencies, unscheduled, outOfRange };
}
