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
  /** Only one of start or due is set: drawn as a diamond on that day. A task that starts and ends the same day is a one-day bar. */
  milestone: boolean;
  overdue: boolean;
  row: number;
  /** On its project's critical path: the longest chain of unfinished, dependent tasks. */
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
 */
export function buildGantt(tasks: Task[], projects: Project[], from: DateString, days: number, today: DateString, showCritical = true): GanttLayout {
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
      milestone: !task.startDate || !task.dueDate,
      overdue: isOverdue(task, today),
      row: 0,
      critical: false,
      dependents: 0,
    });
  }
  // "No project" goes last; projects keep their earliest-task order.
  const ordered = [...groups.values()].sort((a, b) => Number(a.id === "none") - Number(b.id === "none"));
  let row = 0;
  for (const g of ordered) {
    g.bars = applyManualOrder(followDependencies(g.bars));
    row++; // group header row
    for (const bar of g.bars) bar.row = row++;
  }

  const waiting = new Map<string, number>();
  for (const t of tasks) if (t.status !== "completed") for (const id of t.dependsOn) waiting.set(id, (waiting.get(id) ?? 0) + 1);
  for (const g of ordered) {
    for (const b of g.bars) b.dependents = b.task.status === "completed" ? 0 : (waiting.get(b.task.id) ?? 0);
    if (showCritical) for (const b of criticalPath(g.bars)) b.critical = true;
  }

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
 * The chain of unfinished tasks, each depending on the one before, with the most days of work in total:
 * the chain that decides when the project can finish. Only chains of two or more tasks count, since a lone
 * task is not a path. Ties go to the chain that ends first in row order.
 */
export function criticalPath(bars: GanttBar[]): GanttBar[] {
  const open = new Map(bars.filter((b) => b.task.status !== "completed").map((b) => [b.task.id, b]));
  const days = (t: Task) => diffDays((t.startDate ?? t.dueDate) as DateString, (t.dueDate ?? t.startDate) as DateString) + 1;
  const best = new Map<string, { total: number; prev: GanttBar | null }>();
  const visit = (b: GanttBar, seen: Set<string>): number => {
    const known = best.get(b.task.id);
    if (known) return known.total;
    let prev: GanttBar | null = null;
    let before = 0;
    for (const id of b.task.dependsOn) {
      const p = open.get(id);
      if (!p || seen.has(id)) continue; // finished, elsewhere, or a cycle
      const total = visit(p, new Set(seen).add(b.task.id));
      if (total > before) [before, prev] = [total, p];
    }
    best.set(b.task.id, { total: before + days(b.task), prev });
    return before + days(b.task);
  };
  let end: GanttBar | null = null;
  let longest = 0;
  for (const b of open.values()) {
    const total = visit(b, new Set([b.task.id]));
    if (best.get(b.task.id)?.prev && total > longest) [end, longest] = [b, total];
  }
  const path: GanttBar[] = [];
  for (let b = end; b; b = best.get(b.task.id)?.prev ?? null) path.unshift(b);
  return path;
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
