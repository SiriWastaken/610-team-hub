import type { Task, TaskStatus } from "./domain";

/** An order value that sorts between two neighbours; either side may be missing (column edge). */
export function orderBetween(before: number | undefined, after: number | undefined): number {
  if (before !== undefined && after !== undefined) return (before + after) / 2;
  if (before !== undefined) return before + 1024;
  if (after !== undefined) return after - 1024;
  return Date.now();
}

/** Checked-off cards land on top of Completed; reopened ones at the bottom of Not started. */
export function checkOff(task: Task, columnTasks: Task[]): { status: TaskStatus; order: number } {
  const status: TaskStatus = task.status === "completed" ? "not_started" : "completed";
  const orders = columnTasks.filter((t) => t.status === status && t.id !== task.id).map((t) => t.order);
  const order =
    status === "completed"
      ? orderBetween(undefined, orders.length ? Math.min(...orders) : undefined)
      : orderBetween(orders.length ? Math.max(...orders) : undefined, undefined);
  return { status, order };
}

/** Where a dragged card lands among the other cards of a column, from the pointer's y and each card's top and height. */
export function slotIndex(cards: { top: number; height: number }[], y: number): number {
  const i = cards.findIndex((c) => y < c.top + c.height / 2);
  return i === -1 ? cards.length : i;
}

/** The column under the pointer, by x only, so a drop above or below a short column still lands in it. Nearest column when between them. */
export function columnAt(columns: { left: number; right: number }[], x: number): number {
  if (columns.length === 0) return -1;
  let best = 0;
  let bestDist = Infinity;
  columns.forEach((c, i) => {
    const d = x < c.left ? c.left - x : x > c.right ? x - c.right : 0;
    if (d < bestDist) [best, bestDist] = [i, d];
  });
  return best;
}
