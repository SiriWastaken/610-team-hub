import { addDays, diffDays } from "./dates";
import type { DateString, Phase, Project, Task } from "./domain";
import { isOverdue } from "./task-filters";

export interface GanttBar {
  task: Task;
  /** Day offsets from the range start, inclusive, clamped to the visible range. */
  start: number;
  end: number;
  clippedStart: boolean;
  clippedEnd: boolean;
  /** Only one of start or due is set: drawn as a diamond on that day. A task that starts and ends the same day is a one-day bar. */
  milestone: boolean;
  overdue: boolean;
  row: number;
  /** An executive put it on the critical path. */
  critical: boolean;
  /** Unfinished tasks waiting on this one. Two or more makes it extremely urgent. */
  dependents: number;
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
 * Rows are grouped by project, or by season phase when `phases` is given: the phase that contains the
 * task's deadline (its start when it has no deadline), in date order.
 */
export function buildGantt(tasks: Task[], projects: Project[], from: DateString, days: number, today: DateString, phases?: Phase[]): GanttLayout {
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

  const projectName = new Map((phases ?? projects).map((p) => [p.id, p.name]));
  const groups = new Map<string, GanttGroup>();
  for (const { task, s, e } of visible) {
    const own = phases ? phaseAt(phases, task.dueDate ?? s)?.id : task.projectId;
    const key = own && projectName.has(own) ? own : "none";
    if (!groups.has(key)) groups.set(key, { id: key, name: key === "none" ? (phases ? "No phase" : "No project") : (projectName.get(key) as string), bars: [] });
    const start = diffDays(from, s);
    const end = diffDays(from, e);
    (groups.get(key) as GanttGroup).bars.push({
      task,
      start: Math.max(0, start),
      end: Math.min(days - 1, end),
      clippedStart: start < 0,
      clippedEnd: end > days - 1,
      milestone: !task.startDate || !task.dueDate,
      overdue: isOverdue(task, today),
      row: 0,
      critical: task.critical,
      dependents: 0,
    });
  }
  // "No project" goes last; projects keep their earliest-task order, and phases come in calendar order.
  const phaseIndex = new Map((phases ?? []).map((p, i) => [p.id, i]));
  const ordered = [...groups.values()].sort(
    (a, b) => Number(a.id === "none") - Number(b.id === "none") || (phaseIndex.get(a.id) ?? 0) - (phaseIndex.get(b.id) ?? 0),
  );
  let row = 0;
  for (const g of ordered) {
    g.bars = applyManualOrder(followDependencies(g.bars));
    row++; // group header row
    for (const bar of g.bars) bar.row = row++;
  }

  const waiting = new Map<string, number>();
  for (const t of tasks) if (t.status !== "completed") for (const id of t.dependsOn) waiting.set(id, (waiting.get(id) ?? 0) + 1);
  for (const g of ordered) for (const b of g.bars) b.dependents = b.task.status === "completed" ? 0 : (waiting.get(b.task.id) ?? 0);

  const byId = new Map(ordered.flatMap((g) => g.bars.map((b) => [b.task.id, b] as const)));
  const dependencies = ordered.flatMap((g) =>
    g.bars.flatMap((to) =>
      to.task.dependsOn.map((id) => byId.get(id)).filter((b): b is GanttBar => !!b).map((from) => ({ from, to })),
    ),
  );
  return { groups: ordered, dependencies, unscheduled, outOfRange };
}

/**
 * Reorders date-sorted bars so each task sits right under the task it waits on: a task is placed as soon
 * as all its predecessors in the group are, and its ready dependents follow it before anything else.
 * Unrelated tasks keep date order. Dependencies outside the group, and cycles, never block a task.
 */
function followDependencies(bars: GanttBar[]): GanttBar[] {
  const ids = new Set(bars.map((b) => b.task.id));
  const dependents = new Map<string, GanttBar[]>();
  for (const b of bars) for (const id of b.task.dependsOn) if (ids.has(id)) dependents.set(id, [...(dependents.get(id) ?? []), b]);
  const placed = new Set<string>();
  const out: GanttBar[] = [];
  const ready = (b: GanttBar) => !placed.has(b.task.id) && b.task.dependsOn.every((id) => !ids.has(id) || placed.has(id));
  const place = (b: GanttBar) => {
    placed.add(b.task.id);
    out.push(b);
    for (const next of dependents.get(b.task.id) ?? []) if (ready(next)) place(next);
  };
  for (const b of bars) if (ready(b)) place(b);
  for (const b of bars) if (!placed.has(b.task.id)) place(b); // cycles
  return out;
}

/**
 * Rows someone dragged keep their saved order. Rows never moved stay where the default put them: right
 * after the row that came before them by default, so a new task still lands under its predecessor.
 */
function applyManualOrder(bars: GanttBar[]): GanttBar[] {
  const out = bars.filter((b) => b.task.ganttOrder !== null).sort((a, b) => (a.task.ganttOrder as number) - (b.task.ganttOrder as number));
  if (out.length === 0) return bars;
  bars.forEach((b, i) => {
    if (b.task.ganttOrder !== null) return;
    out.splice(i === 0 ? 0 : out.indexOf(bars[i - 1]) + 1, 0, b);
  });
  return out;
}

/**
 * How a title fits on a bar of `width` pixels: inside at the normal size, inside at a smaller size, or
 * beside the bar when even the smallest size would cut it off. Uses an average glyph width, which is
 * close enough for Inter at these sizes.
 */
export function barLabel(title: string, width: number): { inside: boolean; fontSize: number } {
  const padding = 12;
  const fits = (size: number) => title.length * size * 0.56 + padding <= width;
  for (const size of [11, 10, 9]) if (fits(size)) return { inside: true, fontSize: size };
  return { inside: false, fontSize: 11 };
}

/** `ids` with `id` moved to `index`. */
export function moveTo(ids: string[], id: string, index: number): string[] {
  const rest = ids.filter((x) => x !== id);
  return [...rest.slice(0, index), id, ...rest.slice(index)];
}

/** The row order a drag saves: the same numbers the server writes, so a pending drop draws as it will look. */
export function withGanttOrder(tasks: Task[], ids: string[]): Task[] {
  const at = new Map(ids.map((id, i) => [id, (i + 1) * 1024]));
  return tasks.map((t) => (at.has(t.id) ? { ...t, ganttOrder: at.get(t.id) as number } : t));
}

/**
 * A dependency arrow with at most one bend, never looping back. If the next task starts after this one
 * ends: right from the end of the bar, then straight down (or up) into the start of the next one. If they
 * overlap: one straight vertical line from this bar into the next, inside both.
 */
export function arrowPath(from: GanttBar, to: GanttBar, dayWidth: number, row: number, spread = 0): string {
  const half = (b: GanttBar) => (b.milestone ? 10 : row / 2 - 7);
  const left = (b: GanttBar) => (b.milestone ? (b.start + 0.5) * dayWidth : b.start * dayWidth + 1);
  const right = (b: GanttBar) => (b.milestone ? (b.start + 0.5) * dayWidth : (b.end + 1) * dayWidth - 1);
  const dir = to.row >= from.row ? 1 : -1;
  const y1 = from.row * row + row / 2;
  const y2 = to.row * row + row / 2 - half(to) * dir;
  // Just inside the start of the next bar (its centre for a milestone).
  const x = left(to) + (to.milestone ? 0 : Math.min(8, (right(to) - left(to)) / 2)) + spread;
  const x1 = right(from) + (from.milestone ? 8 : 0);
  if (x - x1 >= 6) {
    const r = Math.min(4, Math.abs(y2 - y1));
    return `M${x1} ${y1} H${x - r} Q${x} ${y1} ${x} ${y1 + r * dir} V${y2}`;
  }
  const xs = Math.min(Math.max(x, left(from) + 4), right(from) - 4);
  return `M${xs} ${y1 + half(from) * dir} V${y2}`;
}

/** The first phase that contains `date`. */
export function phaseAt(phases: Phase[], date: DateString): Phase | undefined {
  return phases.find((p) => p.startDate <= date && date <= p.endDate);
}

/** Longest range the timeline will draw, so a mistyped year cannot make the page build millions of days. */
const MAX_DAYS = 36500;

/** The range that shows every dated task, plus today and a few days either side. */
export function fitRange(tasks: Task[], today: DateString): { from: DateString; days: number } {
  const dates = tasks.flatMap((t) => [t.startDate, t.dueDate]).filter((d): d is DateString => Boolean(d));
  if (dates.length === 0) return { from: addDays(today, -7), days: 42 };
  dates.push(today);
  dates.sort();
  const from = addDays(dates[0], -3);
  return { from, days: Math.min(MAX_DAYS, diffDays(from, dates[dates.length - 1]) + 4) };
}
