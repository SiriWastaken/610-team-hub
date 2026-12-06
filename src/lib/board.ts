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
