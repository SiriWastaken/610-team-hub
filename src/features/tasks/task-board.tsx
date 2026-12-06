"use client";

import { ChevronRight, Columns3, List, Search } from "lucide-react";
import { useEffect, useMemo, useOptimistic, useState, useTransition } from "react";
import { setTaskStatusAction, setTaskViewAction } from "@/app/actions";
import { useCan, useWorkspace } from "@/components/shell/workspace";
import { cn } from "@/components/ui/cn";
import { Avatar, StatusIcon } from "@/components/ui/icons";
import { EmptyState } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { relativeDay } from "@/lib/dates";
import { STATUS_LABELS, TASK_STATUSES, type Task, type TaskStatus } from "@/lib/domain";
import { DEFAULT_FILTER, filterTasks, isOverdue, sortTasks } from "@/lib/task-filters";
import { QuickAdd } from "./quick-add";
import { useTaskDialog } from "./task-dialog";
import { TaskRow } from "./task-row";

export type View = "board" | "list";
const LIST_ORDER: TaskStatus[] = ["in_progress", "blocked", "not_started", "completed"];

/** True when the user is typing, so single-key shortcuts stay out of the way. */
export const isTyping = (e: KeyboardEvent) =>
  e.target instanceof HTMLElement && (e.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName));

export function TaskBoard({ subteamId, initialView = "board" }: { subteamId: string; initialView?: View }) {
  const ws = useWorkspace();
  const canEdit = useCan("task:write");
  const toast = useToast();
  const { newTask } = useTaskDialog();
  const [query, setQuery] = useState("");
  const [mine, setMine] = useState(false);
  const [view, setView] = useState<View>(initialView);
  const [, startTransition] = useTransition();

  // Remembered in a cookie so the server renders the chosen view on the next visit.
  const changeView = (v: View) => {
    setView(v);
    void setTaskViewAction(v);
  };

  const all = useMemo(() => ws.tasks.filter((t) => t.subteamId === subteamId), [ws.tasks, subteamId]);
  // Moves show instantly; the server confirms and live updates bring everyone else in line.
  const [tasks, moveOptimistic] = useOptimistic(all, (list, m: { id: string; status: TaskStatus }) =>
    list.map((t) => (t.id === m.id ? { ...t, status: m.status } : t)),
  );
  const visible = useMemo(
    () => sortTasks(filterTasks(tasks, { ...DEFAULT_FILTER, query, status: "all", assigneeId: mine ? ws.me.uid : "all" }), "due"),
    [tasks, query, mine, ws.me.uid],
  );

  const move = (task: Task, status: TaskStatus) => {
    if (task.status === status) return;
    startTransition(async () => {
      moveOptimistic({ id: task.id, status });
      const r = await setTaskStatusAction(task.id, status);
      if (!r.ok) toast(r.error, "error");
    });
  };

  useEffect(() => {
    if (!canEdit) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "c" && !e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(e)) {
        e.preventDefault();
        newTask({ subteamId });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canEdit, newTask, subteamId]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2 md:px-5">
        <div className="relative w-40 shrink sm:w-56">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-3" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            aria-label="Search tasks"
            className="h-7 w-full rounded-md border border-line bg-surface pr-2 pl-7 text-sm outline-none placeholder:text-fg-3 focus:border-accent"
          />
        </div>
        <button
          type="button"
          aria-pressed={mine}
          onClick={() => setMine((m) => !m)}
          className={cn(
            "h-7 shrink-0 rounded-md border px-2.5 text-sm",
            mine ? "border-accent bg-accent-soft text-accent-text" : "border-line text-fg-2 hover:bg-hover",
          )}
        >
          My tasks
        </button>
        <div role="group" aria-label="View" className="ml-auto flex shrink-0 rounded-md border border-line p-0.5">
          {(
            [
              ["board", Columns3, "Board"],
              ["list", List, "List"],
            ] as const
          ).map(([v, Icon, label]) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => changeView(v)}
              className={cn(
                "flex h-6 items-center gap-1.5 rounded px-2 text-sm",
                view === v ? "bg-active text-fg" : "text-fg-3 hover:text-fg",
              )}
            >
              <Icon className="size-3.5" />
              <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>
      </div>

      {all.length === 0 && !canEdit ? (
        <EmptyState className="px-3 md:px-5" title="No tasks on this board yet" body="Executives add tasks here. Check back later." />
      ) : view === "board" ? (
        <Board tasks={visible} subteamId={subteamId} canEdit={canEdit} onMove={move} />
      ) : (
        <ListView tasks={visible} subteamId={subteamId} canEdit={canEdit} />
      )}
    </div>
  );
}

function Board({
  tasks,
  subteamId,
  canEdit,
  onMove,
}: {
  tasks: Task[];
  subteamId: string;
  canEdit: boolean;
  onMove: (task: Task, status: TaskStatus) => void;
}) {
  const [over, setOver] = useState<TaskStatus | null>(null);
  const byId = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);

  return (
    <div className="scroll-quiet flex min-h-0 flex-1 gap-3 overflow-x-auto p-3 md:px-5">
      {TASK_STATUSES.map((status) => {
        const column = tasks.filter((t) => t.status === status);
        if (status === "completed") column.sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
        return (
          <section
            key={status}
            aria-label={STATUS_LABELS[status]}
            onDragOver={(e) => {
              if (!canEdit) return;
              e.preventDefault();
              setOver(status);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              const task = byId.get(e.dataTransfer.getData("text/task-id"));
              if (task) onMove(task, status);
            }}
            className={cn(
              "flex w-72 shrink-0 flex-col rounded-lg bg-sidebar transition-colors xl:w-auto xl:min-w-60 xl:flex-1",
              over === status && "bg-accent-soft",
            )}
          >
            <h2 className="flex h-9 items-center gap-2 px-3 text-xs font-medium text-fg-2">
              <StatusIcon status={status} />
              {STATUS_LABELS[status]}
              <span className="tabular text-fg-3">{column.length}</span>
            </h2>
            <ul className="flex flex-col gap-1.5 px-1.5">
              {column.map((t) => (
                <Card key={t.id} task={t} draggable={canEdit} />
              ))}
            </ul>
            {canEdit && status !== "completed" && <QuickAdd subteamId={subteamId} status={status} className="p-1.5" />}
            <div className="h-1.5" />
          </section>
        );
      })}
    </div>
  );
}

function Card({ task, draggable }: { task: Task; draggable: boolean }) {
  const ws = useWorkspace();
  const { openTask } = useTaskDialog();
  const assignee = ws.lookup.user(task.assigneeId);
  const project = ws.lookup.project(task.projectId);
  const overdue = isOverdue(task, ws.today);
  const urgent = task.priority === "urgent" || task.priority === "high";
  const done = task.status === "completed";

  return (
    <li
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/task-id", task.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      className={cn(
        "rounded-md border border-line bg-surface shadow-[0_1px_1px_rgb(0_0_0/0.03)] hover:border-line-strong",
        draggable && "cursor-grab active:cursor-grabbing",
      )}
    >
      <button type="button" onClick={() => openTask(task.id)} className="flex w-full flex-col gap-1.5 px-2.5 py-2 text-left">
        <span className={cn("text-sm leading-snug", done && "text-fg-3 line-through decoration-fg-3/50")}>{task.title}</span>
        {(task.dueDate || assignee || project || urgent) && !done && (
          <span className="flex items-center gap-2 text-xs text-fg-3">
            {urgent && <span className={task.priority === "urgent" ? "font-medium text-danger" : "text-warning"}>{task.priority === "urgent" ? "Urgent" : "High"}</span>}
            {task.dueDate && <span className={cn("tabular", overdue && "font-medium text-danger")}>{relativeDay(task.dueDate, ws.today)}</span>}
            {project && <span className="min-w-0 truncate">{project.name}</span>}
            {assignee && (
              <span className="ml-auto" title={assignee.displayName}>
                <Avatar name={assignee.displayName} photoURL={assignee.photoURL} />
              </span>
            )}
          </span>
        )}
      </button>
    </li>
  );
}

function ListView({ tasks, subteamId, canEdit }: { tasks: Task[]; subteamId: string; canEdit: boolean }) {
  const [showDone, setShowDone] = useState(false);
  return (
    <div>
      {canEdit && <QuickAdd subteamId={subteamId} className="border-b border-line px-1.5 py-1 md:px-3.5" />}
      {LIST_ORDER.map((status) => {
        const rows = tasks.filter((t) => t.status === status);
        if (rows.length === 0) return null;
        const collapsed = status === "completed" && !showDone;
        return (
          <section key={status} aria-label={STATUS_LABELS[status]}>
            <button
              type="button"
              disabled={status !== "completed"}
              onClick={() => setShowDone((s) => !s)}
              aria-expanded={!collapsed}
              className="sticky top-12 z-10 flex h-8 w-full items-center gap-2 border-b border-line bg-sidebar px-3 text-left text-xs font-medium text-fg-2 md:px-5"
            >
              {status === "completed" && <ChevronRight className={cn("size-3.5 text-fg-3 transition-transform", !collapsed && "rotate-90")} />}
              <StatusIcon status={status} />
              {STATUS_LABELS[status]}
              <span className="tabular text-fg-3">{rows.length}</span>
            </button>
            {!collapsed && (
              <ul>
                {rows.map((t) => (
                  <TaskRow key={t.id} task={t} />
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
