"use client";

import { ChevronRight, Plus, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useCan, useWorkspace } from "@/components/shell/workspace";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Select } from "@/components/ui/field";
import { StatusIcon } from "@/components/ui/icons";
import { EmptyState, Kbd } from "@/components/ui/misc";
import { PRIORITY_LABELS, STATUS_LABELS, TASK_PRIORITIES, TASK_STATUSES, type TaskStatus } from "@/lib/domain";
import { DEFAULT_FILTER, filterTasks, sortTasks, type TaskFilter, type TaskSort } from "@/lib/task-filters";
import { useTaskDialog } from "./task-dialog";
import { TaskRow } from "./task-row";

const GROUP_ORDER: TaskStatus[] = ["in_progress", "blocked", "not_started", "completed"];

/** True when the user is typing, so single-key shortcuts stay out of the way. */
export const isTyping = (e: KeyboardEvent) =>
  e.target instanceof HTMLElement && (e.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName));

export function TaskBoard({ subteamId }: { subteamId: string }) {
  const ws = useWorkspace();
  const canEdit = useCan("task:write");
  const { newTask } = useTaskDialog();
  const [filter, setFilter] = useState<TaskFilter>(DEFAULT_FILTER);
  const [sort, setSort] = useState<TaskSort>("due");
  const [collapsed, setCollapsed] = useState<Partial<Record<TaskStatus, boolean>>>({ completed: true });

  const all = useMemo(() => ws.tasks.filter((t) => t.subteamId === subteamId), [ws.tasks, subteamId]);
  const visible = useMemo(() => sortTasks(filterTasks(all, filter), sort), [all, filter, sort]);
  const set = <K extends keyof TaskFilter>(k: K, v: TaskFilter[K]) => setFilter((f) => ({ ...f, [k]: v }));
  const filtered = JSON.stringify(filter) !== JSON.stringify(DEFAULT_FILTER);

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

  const projects = ws.projects.filter((p) => all.some((t) => t.projectId === p.id));
  const assignees = ws.users.filter((u) => all.some((t) => t.assigneeId === u.uid));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="scroll-quiet flex items-center gap-2 overflow-x-auto border-b border-line px-3 py-2 md:flex-wrap md:px-5">
        <div className="relative w-40 shrink-0 sm:w-56">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-3" />
          <input
            value={filter.query}
            onChange={(e) => set("query", e.target.value)}
            placeholder="Filter tasks"
            aria-label="Filter tasks by text"
            className="h-7 w-full rounded-md border border-line bg-surface pr-2 pl-7 text-sm outline-none placeholder:text-fg-3 focus:border-accent"
          />
        </div>
        <FilterSelect label="Status" value={filter.status} onChange={(v) => set("status", v as TaskFilter["status"])}>
          <option value="open">Open</option>
          <option value="all">All statuses</option>
          {TASK_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect label="Priority" value={filter.priority} onChange={(v) => set("priority", v as TaskFilter["priority"])}>
          <option value="all">Any priority</option>
          {TASK_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABELS[p]}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect label="Assignee" value={filter.assigneeId} onChange={(v) => set("assigneeId", v)}>
          <option value="all">Anyone</option>
          <option value="unassigned">Unassigned</option>
          <option value={ws.me.uid}>Me</option>
          {assignees
            .filter((u) => u.uid !== ws.me.uid)
            .map((u) => (
              <option key={u.uid} value={u.uid}>
                {u.displayName}
              </option>
            ))}
        </FilterSelect>
        {projects.length > 0 && (
          <FilterSelect label="Project" value={filter.projectId} onChange={(v) => set("projectId", v)}>
            <option value="all">Any project</option>
            <option value="none">No project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </FilterSelect>
        )}
        {filtered && (
          <Button variant="ghost" size="sm" onClick={() => setFilter(DEFAULT_FILTER)}>
            Clear
          </Button>
        )}
        <div className="shrink-0 md:ml-auto">
          <FilterSelect label="Sort" value={sort} onChange={(v) => setSort(v as TaskSort)}>
            <option value="due">Sort: Due date</option>
            <option value="priority">Sort: Priority</option>
            <option value="updated">Sort: Recently updated</option>
            <option value="created">Sort: Newest</option>
            <option value="title">Sort: Title</option>
          </FilterSelect>
        </div>
      </div>

      {all.length === 0 ? (
        <EmptyState
          className="px-3 md:px-5"
          title="No tasks on this board yet"
          body={
            canEdit ? (
              <>
                Create the first task for this subteam. Press <Kbd>C</Kbd> anywhere on this page.
              </>
            ) : (
              "Executives add tasks here. Check back later."
            )
          }
          action={
            canEdit && (
              <Button variant="primary" size="sm" onClick={() => newTask({ subteamId })}>
                <Plus />
                New task
              </Button>
            )
          }
        />
      ) : visible.length === 0 && !filtered && all.every((t) => t.status === "completed") ? (
        <EmptyState
          className="px-3 md:px-5"
          title="Every task on this board is completed"
          action={<Button size="sm" onClick={() => set("status", "all")}>Show completed</Button>}
        />
      ) : visible.length === 0 ? (
        <EmptyState className="px-3 md:px-5" title="No tasks match these filters" action={<Button size="sm" onClick={() => setFilter(DEFAULT_FILTER)}>Clear filters</Button>} />
      ) : (
        <div>
          {GROUP_ORDER.map((status) => {
            const rows = visible.filter((t) => t.status === status);
            if (rows.length === 0) return null;
            const isCollapsed = collapsed[status] && filter.status !== status;
            return (
              <section key={status} aria-label={STATUS_LABELS[status]}>
                <button
                  type="button"
                  onClick={() => setCollapsed((c) => ({ ...c, [status]: !isCollapsed }))}
                  aria-expanded={!isCollapsed}
                  className="sticky top-12 z-10 flex h-8 w-full items-center gap-2 border-b border-line bg-sidebar px-3 text-left text-xs font-medium text-fg-2 md:px-5"
                >
                  <ChevronRight className={cn("size-3.5 text-fg-3 transition-transform", !isCollapsed && "rotate-90")} />
                  <StatusIcon status={status} />
                  {STATUS_LABELS[status]}
                  <span className="tabular text-fg-3">{rows.length}</span>
                  {canEdit && status !== "completed" && (
                    <span
                      role="button"
                      tabIndex={0}
                      aria-label={`New ${STATUS_LABELS[status].toLowerCase()} task`}
                      onClick={(e) => {
                        e.stopPropagation();
                        newTask({ subteamId, status });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.stopPropagation();
                          newTask({ subteamId, status });
                        }
                      }}
                      className="ml-auto grid size-6 place-items-center rounded text-fg-3 hover:bg-active hover:text-fg"
                    >
                      <Plus className="size-3.5" />
                    </span>
                  )}
                </button>
                {!isCollapsed && (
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
      )}
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  children: React.ReactNode;
}) {
  return (
    <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="h-7 shrink-0 text-sm">
      {children}
    </Select>
  );
}
