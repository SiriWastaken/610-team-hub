"use client";

import { useTransition } from "react";
import { setTaskStatusAction } from "@/app/actions";
import { useCan, useWorkspace } from "@/components/shell/workspace";
import { cn } from "@/components/ui/cn";
import { Avatar, PriorityIcon, StatusIcon, SubteamDot } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { relativeDay } from "@/lib/dates";
import { STATUS_LABELS, TASK_STATUSES, type Task, type TaskStatus } from "@/lib/domain";
import { isOverdue } from "@/lib/task-filters";
import { useTaskDialog } from "./task-dialog";

/** Dense, Linear-style task row. Clicking opens the task; the status glyph is a quick status menu for editors. */
export function TaskRow({ task, showSubteam = false }: { task: Task; showSubteam?: boolean }) {
  const ws = useWorkspace();
  const { openTask } = useTaskDialog();
  const project = ws.lookup.project(task.projectId);
  const assignee = ws.lookup.user(task.assigneeIds[0] ?? null);
  const subteam = ws.lookup.subteam(task.subteamId);
  const overdue = isOverdue(task, ws.today);

  return (
    <li className="group flex h-10 items-center gap-3 border-b border-line px-3 text-sm last:border-b-0 hover:bg-hover md:px-5">
      <StatusControl task={task} />
      {(task.priority === "urgent" || task.priority === "high") && <PriorityIcon priority={task.priority} className="hidden sm:block" />}
      <button
        type="button"
        onClick={() => openTask(task.id)}
        className={cn(
          "min-w-0 flex-1 truncate text-left outline-offset-2",
          task.status === "completed" && "text-fg-3 line-through decoration-fg-3/50",
        )}
      >
        {task.title}
      </button>
      {showSubteam && subteam && (
        <span className="hidden items-center gap-1.5 text-xs text-fg-3 md:flex">
          <SubteamDot color={subteam.color} />
          {subteam.name}
        </span>
      )}
      {project && <span className="hidden max-w-40 truncate text-xs text-fg-3 lg:block">{project.name}</span>}
      {task.dueDate && (
        <span className={cn("tabular w-20 shrink-0 text-right text-xs", overdue ? "font-medium text-danger" : "text-fg-3")}>
          {relativeDay(task.dueDate, ws.today)}
        </span>
      )}
      <span className="w-5 shrink-0" title={assignee?.displayName ?? "Unassigned"}>
        {assignee ? <Avatar name={assignee.displayName} photoURL={assignee.photoURL} /> : null}
      </span>
    </li>
  );
}

function StatusControl({ task }: { task: Task }) {
  const canEdit = useCan("task:write");
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  if (!canEdit) return <StatusIcon status={task.status} />;

  return (
    <label className={cn("relative grid size-5 shrink-0 cursor-pointer place-items-center rounded hover:bg-active", pending && "opacity-50")}>
      <StatusIcon status={task.status} />
      <select
        aria-label={`Status of ${task.title}`}
        value={task.status}
        disabled={pending}
        onChange={(e) => {
          const status = e.target.value as TaskStatus;
          startTransition(async () => {
            const r = await setTaskStatusAction(task.id, status);
            if (!r.ok) toast(r.error, "error");
            else if (status === "completed") toast(`Completed "${task.title}"`);
          });
        }}
        className="absolute inset-0 cursor-pointer opacity-0"
      >
        {TASK_STATUSES.map((s) => (
          <option key={s} value={s}>
            {STATUS_LABELS[s]}
          </option>
        ))}
      </select>
    </label>
  );
}
