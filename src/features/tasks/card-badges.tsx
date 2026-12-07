"use client";

import { AlignLeft, Clock, MessageSquare, Paperclip, SquareCheckBig } from "lucide-react";
import { useWorkspace } from "@/components/shell/workspace";
import { cn } from "@/components/ui/cn";
import { Avatar } from "@/components/ui/icons";
import { diffDays, formatDate } from "@/lib/dates";
import { checklistProgress } from "@/lib/checklists";
import type { Task } from "@/lib/domain";

/** The small row under a card title: priority, due date, details, comments, links, people. Renders nothing when there is nothing to say. */
export function CardBadges({ task }: { task: Task }) {
  const ws = useWorkspace();
  const done = task.status === "completed";
  const people = task.assigneeIds.flatMap((id) => ws.lookup.user(id) ?? []);
  const project = ws.lookup.project(task.projectId);
  const urgent = !done && (task.priority === "urgent" || task.priority === "high");
  const days = task.dueDate ? diffDays(ws.today, task.dueDate) : null;
  const checks = checklistProgress(task.checklists);
  if (!urgent && !task.dueDate && !task.description && !task.commentCount && !task.attachments.length && !checks.total && people.length === 0 && !project)
    return null;

  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-3">
      {urgent && (
        <span className={cn("rounded px-1.5 py-px font-medium", task.priority === "urgent" ? "bg-danger-soft text-danger" : "bg-warning-soft text-warning")}>
          {task.priority === "urgent" ? "Urgent" : "High"}
        </span>
      )}
      {task.dueDate && days !== null && (
        <span
          title={`Due ${formatDate(task.dueDate, "weekday")}`}
          className={cn(
            "tabular flex items-center gap-1 rounded px-1 py-px",
            done ? "bg-accent-soft text-accent-text" : days < 0 ? "bg-danger-soft text-danger" : days <= 1 ? "bg-warning-soft text-warning" : "",
          )}
        >
          <Clock className="size-3" />
          {formatDate(task.dueDate)}
        </span>
      )}
      {task.description && <AlignLeft className="size-3.5" aria-label="Has details" />}
      {task.commentCount > 0 && (
        <span className="tabular flex items-center gap-0.5" aria-label={`${task.commentCount} comments`}>
          <MessageSquare className="size-3" />
          {task.commentCount}
        </span>
      )}
      {task.attachments.length > 0 && (
        <span className="tabular flex items-center gap-0.5" aria-label={`${task.attachments.length} attachments`}>
          <Paperclip className="size-3" />
          {task.attachments.length}
        </span>
      )}
      {checks.total > 0 && (
        <span
          className={cn("tabular flex items-center gap-1 rounded px-1 py-px", checks.done === checks.total && "bg-accent-soft text-accent-text")}
          aria-label={`Checklist: ${checks.done} of ${checks.total} done`}
        >
          <SquareCheckBig className="size-3" />
          {checks.done}/{checks.total}
        </span>
      )}
      {project && <span className="min-w-0 truncate">{project.name}</span>}
      {people.length > 0 && (
        <span className="ml-auto flex shrink-0 items-center gap-1" aria-label={`Members: ${people.map((u) => u.displayName).join(", ")}`}>
          {people.slice(0, people.length > 3 ? 2 : 3).map((u) => (
            <span key={u.uid} title={u.displayName} className="flex">
              <Avatar name={u.displayName} photoURL={u.photoURL} size={22} />
            </span>
          ))}
          {people.length > 3 && (
            <span title={people.slice(2).map((u) => u.displayName).join(", ")} className="tabular grid h-[22px] min-w-[22px] place-items-center rounded-full bg-active px-1 text-2xs font-semibold text-fg-2">
              +{people.length - 2}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
