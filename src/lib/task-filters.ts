import type { Task, TaskPriority, TaskStatus } from "./domain";

export type TaskSort = "due" | "priority" | "updated" | "created" | "title";
export interface TaskFilter {
  query: string;
  status: "open" | "all" | TaskStatus;
  priority: "all" | TaskPriority;
  assigneeId: "all" | "unassigned" | string;
  projectId: "all" | "none" | string;
}

export const DEFAULT_FILTER: TaskFilter = { query: "", status: "open", priority: "all", assigneeId: "all", projectId: "all" };

const PRIORITY_RANK: Record<TaskPriority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

export function filterTasks(tasks: Task[], f: TaskFilter): Task[] {
  const q = f.query.trim().toLowerCase();
  return tasks.filter(
    (t) =>
      (f.status === "all" || (f.status === "open" ? t.status !== "completed" : t.status === f.status)) &&
      (f.priority === "all" || t.priority === f.priority) &&
      (f.assigneeId === "all" || (f.assigneeId === "unassigned" ? t.assigneeIds.length === 0 : t.assigneeIds.includes(f.assigneeId))) &&
      (f.projectId === "all" || (f.projectId === "none" ? !t.projectId : t.projectId === f.projectId)) &&
      (!q || t.title.toLowerCase().includes(q) || t.description.toLowerCase().includes(q)),
  );
}

export function sortTasks(tasks: Task[], sort: TaskSort): Task[] {
  const byDue = (a: Task, b: Task) => (a.dueDate ?? "9999-99-99").localeCompare(b.dueDate ?? "9999-99-99");
  const cmp: Record<TaskSort, (a: Task, b: Task) => number> = {
    due: (a, b) => byDue(a, b) || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority],
    priority: (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || byDue(a, b),
    updated: (a, b) => b.updatedAt - a.updatedAt,
    created: (a, b) => b.createdAt - a.createdAt,
    title: (a, b) => a.title.localeCompare(b.title),
  };
  return [...tasks].sort(cmp[sort]);
}

export const isOverdue = (t: Task, today: string) => t.status !== "completed" && t.dueDate !== null && t.dueDate < today;
