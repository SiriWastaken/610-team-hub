import type { Task } from "@/lib/domain";

let n = 0;
export function task(over: Partial<Task> = {}): Task {
  n++;
  return {
    id: `t${n}`,
    title: `Task ${n}`,
    description: "",
    subteamId: "programming",
    status: "not_started",
    priority: "medium",
    startDate: null,
    dueDate: null,
    projectId: null,
    assigneeIds: [],
    attachments: [],
    checklists: [],
    commentCount: 0,
    dependsOn: [],
    order: n,
    ganttOrder: null,
    critical: false,
    createdBy: "u",
    updatedBy: "u",
    createdAt: n,
    updatedAt: n,
    completedAt: null,
    ...over,
  };
}
