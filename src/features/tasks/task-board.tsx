"use client";

import { Check, ChevronRight, Columns3, List, Plus, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { setTaskStatusAction, setTaskViewAction } from "@/app/actions";
import { useCan, useWorkspace } from "@/components/shell/workspace";
import { cn } from "@/components/ui/cn";
import { StatusIcon } from "@/components/ui/icons";
import { EmptyState } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { STATUS_LABELS, TASK_STATUSES, type Task, type TaskStatus } from "@/lib/domain";
import { DEFAULT_FILTER, filterTasks, sortTasks } from "@/lib/task-filters";
import { CardBadges } from "./card-badges";
import { Composer } from "./composer";
import { QuickAdd } from "./quick-add";
import { useTaskDialog } from "./task-dialog";
import { TaskRow } from "./task-row";

export type View = "board" | "list";
type Slot = { status: TaskStatus; index: number };
/** Where the composer sits: after the card with this order, or at the top when null. */
type ComposerAt = { status: TaskStatus; after: number | null };
const LIST_ORDER: TaskStatus[] = ["in_progress", "blocked", "not_started", "completed"];

/** True when the user is typing, so single-key shortcuts stay out of the way. */
export const isTyping = (e: KeyboardEvent) =>
  e.target instanceof HTMLElement && (e.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName));

/** An order value that sorts between two neighbours (either may be missing). */
export function orderBetween(before: number | undefined, after: number | undefined): number {
  if (before !== undefined && after !== undefined) return (before + after) / 2;
  if (before !== undefined) return before + 1024;
  if (after !== undefined) return after - 1024;
  return Date.now();
}

/** Runs a state update inside a view transition when the browser supports it and motion is allowed. */
function animate(update: () => void) {
  if (!document.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return update();
  document.startViewTransition(() => flushSync(update));
}

type Override = { status: TaskStatus; order: number; base: number };

export function TaskBoard({ subteamId, initialView = "board" }: { subteamId: string; initialView?: View }) {
  const ws = useWorkspace();
  const canEdit = useCan("task:write");
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [mine, setMine] = useState(false);
  const [view, setView] = useState<View>(initialView);
  // Local moves show instantly. Each is ignored once the server copy of that task changes (base = its updatedAt).
  const [overrides, setOverrides] = useState<Record<string, Override>>({});
  const [composer, setComposer] = useState<ComposerAt | null>(null);

  const changeView = (v: View) => {
    setView(v);
    void setTaskViewAction(v);
  };

  const tasks = useMemo(
    () =>
      ws.tasks
        .filter((t) => t.subteamId === subteamId)
        .map((t) => {
          const o = overrides[t.id];
          return o && o.base === t.updatedAt ? { ...t, status: o.status, order: o.order } : t;
        }),
    [ws.tasks, subteamId, overrides],
  );
  const visible = filterTasks(tasks, { ...DEFAULT_FILTER, query, status: "all", assigneeId: mine ? ws.me.uid : "all" });

  const move = (task: Task, status: TaskStatus, order: number, withAnimation = false) => {
    if (task.status === status && task.order === order) return;
    const apply = () => setOverrides((o) => ({ ...o, [task.id]: { status, order, base: task.updatedAt } }));
    if (withAnimation) animate(apply);
    else apply();
    void setTaskStatusAction(task.id, status, order).then((r) => {
      if (r.ok) return;
      toast(r.error, "error");
      setOverrides(({ [task.id]: _, ...rest }) => rest);
    });
  };

  const toggleDone = (task: Task) => {
    const reopen = task.status === "completed";
    const target = tasks.filter((t) => t.status === (reopen ? "not_started" : "completed")).map((t) => t.order);
    // Checked-off cards land on top of Completed; reopened ones at the bottom of Not started.
    const order = reopen
      ? orderBetween(target.length ? Math.max(...target) : undefined, undefined)
      : orderBetween(undefined, target.length ? Math.min(...target) : undefined);
    move(task, reopen ? "not_started" : "completed", order, true);
  };

  useEffect(() => {
    if (!canEdit) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "n" || e.key === "c") && !e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(e)) {
        e.preventDefault();
        setView("board");
        setComposer({ status: "not_started", after: null });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canEdit]);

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
              className={cn("flex h-6 items-center gap-1.5 rounded px-2 text-sm", view === v ? "bg-active text-fg" : "text-fg-3 hover:text-fg")}
            >
              <Icon className="size-3.5" />
              <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>
      </div>

      {tasks.length === 0 && !canEdit ? (
        <EmptyState className="px-3 md:px-5" title="No tasks on this board yet" body="Executives add tasks here. Check back later." />
      ) : view === "board" ? (
        <Board
          tasks={visible}
          subteamId={subteamId}
          canEdit={canEdit}
          composer={composer}
          setComposer={setComposer}
          onMove={move}
          onToggleDone={toggleDone}
        />
      ) : (
        <ListView tasks={sortTasks(visible, "due")} subteamId={subteamId} canEdit={canEdit} />
      )}
    </div>
  );
}

function Board({
  tasks,
  subteamId,
  canEdit,
  composer,
  setComposer,
  onMove,
  onToggleDone,
}: {
  tasks: Task[];
  subteamId: string;
  canEdit: boolean;
  composer: ComposerAt | null;
  setComposer: (c: ComposerAt | null) => void;
  onMove: (task: Task, status: TaskStatus, order: number) => void;
  onToggleDone: (task: Task) => void;
}) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [drop, setDrop] = useState<Slot | null>(null);

  const endDrag = () => {
    setDragging(null);
    setDrop(null);
    window.dispatchEvent(new Event("board-drag-end"));
  };

  return (
    <div className="scroll-quiet flex min-h-0 flex-1 items-start gap-3 overflow-x-auto p-3 md:px-5">
      {TASK_STATUSES.map((status) => {
        // The dragged card is left out so indexes match where it will land.
        const column = tasks.filter((t) => t.status === status && t.id !== dragging).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
        const count = tasks.filter((t) => t.status === status).length;
        const dropIndex = drop?.status === status ? drop.index : null;
        const after = composer?.after ?? null;
        const composerIndex = composer?.status === status ? column.filter((t) => after !== null && t.order <= after).length : null;
        const afterIndex = (i: number) => column[i - 1]?.order ?? null;
        const orderAt = (index: number) => orderBetween(column[index - 1]?.order, column[index]?.order);

        const composerEl = composerIndex !== null && (
          <li key="composer" className="py-1">
            <Composer
              subteamId={subteamId}
              status={status}
              order={orderAt(composerIndex)}
              onCreated={(order) => setComposer({ status, after: order })}
              onClose={() => setComposer(null)}
            />
          </li>
        );

        const items: React.ReactNode[] = [];
        column.forEach((t, i) => {
          if (dropIndex === i) items.push(<DropLine key="drop" />);
          if (composerIndex === i) items.push(composerEl);
          else if (canEdit && !dragging) items.push(<Gap key={`gap-${t.id}`} onClick={() => setComposer({ status, after: afterIndex(i) })} />);
          items.push(
            <Card
              key={t.id}
              task={t}
              canEdit={canEdit}
              onToggleDone={() => onToggleDone(t)}
              onDragStart={() => {
                setDragging(t.id);
                setComposer(null);
                // Live refreshes wait until the drop, so the board never re-renders under a drag.
                window.dispatchEvent(new Event("board-drag-start"));
              }}
              onDragEnd={endDrag}
            />,
          );
        });
        if (dropIndex === column.length) items.push(<DropLine key="drop" />);
        if (composerIndex === column.length) items.push(composerEl);

        return (
          <section
            key={status}
            aria-label={STATUS_LABELS[status]}
            onDragOver={(e) => {
              if (!canEdit || !dragging) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              const cards = [...e.currentTarget.querySelectorAll<HTMLElement>("li[data-task-id]")];
              const index = cards.findIndex((el) => {
                const r = el.getBoundingClientRect();
                return e.clientY < r.top + r.height / 2;
              });
              const next = { status, index: index === -1 ? cards.length : index };
              if (drop?.status !== next.status || drop.index !== next.index) setDrop(next);
            }}
            onDrop={(e) => {
              e.preventDefault();
              const task = tasks.find((t) => t.id === e.dataTransfer.getData("text/task-id"));
              const order = orderAt(dropIndex ?? column.length);
              endDrag();
              if (task) onMove(task, status, order);
            }}
            className="flex max-h-full w-72 shrink-0 flex-col rounded-lg bg-sidebar xl:w-auto xl:min-w-60 xl:flex-1"
          >
            <h2 className="flex h-9 shrink-0 items-center gap-2 pr-1.5 pl-3 text-xs font-medium text-fg-2">
              <StatusIcon status={status} />
              {STATUS_LABELS[status]}
              <span className="tabular text-fg-3">{count}</span>
              {canEdit && (
                <button
                  type="button"
                  aria-label={`Add task to top of ${STATUS_LABELS[status]}`}
                  onClick={() => setComposer({ status, after: null })}
                  className="ml-auto grid size-6 place-items-center rounded text-fg-3 hover:bg-active hover:text-fg"
                >
                  <Plus className="size-3.5" />
                </button>
              )}
            </h2>
            <ul className="scroll-quiet flex min-h-2 flex-col overflow-y-auto px-1.5">{items}</ul>
            {canEdit && composerIndex === null ? (
              <button
                type="button"
                onClick={() => setComposer({ status, after: afterIndex(column.length) })}
                className="mx-1.5 mt-1 mb-1.5 flex h-8 shrink-0 items-center gap-2 rounded-md px-2 text-sm text-fg-3 hover:bg-active hover:text-fg"
              >
                <Plus className="size-3.5" />
                Add task
              </button>
            ) : (
              <div className="h-1.5 shrink-0" />
            )}
          </section>
        );
      })}
    </div>
  );
}

/** Hit area between cards: hovering shows where a new card would go, clicking opens the composer there. */
function Gap({ onClick }: { onClick: () => void }) {
  return (
    <li aria-hidden className="group relative h-1.5">
      <button
        type="button"
        tabIndex={-1}
        onClick={onClick}
        className="absolute inset-x-0 -top-0.5 z-10 flex h-2.5 cursor-pointer items-center opacity-0 transition-opacity delay-200 group-hover:opacity-100"
      >
        <span className="h-0.5 flex-1 rounded-full bg-accent" />
        <span className="ml-1 grid size-3.5 place-items-center rounded-full bg-accent text-accent-fg">
          <Plus className="size-2.5" strokeWidth={3} />
        </span>
      </button>
    </li>
  );
}

function DropLine() {
  return <li aria-hidden className="my-0.5 h-0.5 rounded-full bg-accent" />;
}

function Card({
  task,
  canEdit,
  onToggleDone,
  onDragStart,
  onDragEnd,
}: {
  task: Task;
  canEdit: boolean;
  onToggleDone: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const { openTask } = useTaskDialog();
  const done = task.status === "completed";

  return (
    <li
      data-task-id={task.id}
      draggable={canEdit}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/task-id", task.id);
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      style={{ viewTransitionName: `card-${task.id}` }}
      className={cn(
        "group/card relative rounded-md border border-line bg-surface shadow-[0_1px_1px_rgb(0_0_0/0.04)] hover:border-line-strong",
        canEdit && "cursor-grab active:cursor-grabbing",
      )}
    >
      {canEdit && (
        <button
          type="button"
          role="checkbox"
          aria-checked={done}
          aria-label={done ? `Mark ${task.title} not done` : `Mark ${task.title} done`}
          onClick={onToggleDone}
          className={cn(
            "absolute top-2.5 left-2 z-10 grid size-4 place-items-center rounded-full border transition-[opacity,background-color,border-color] duration-150",
            done
              ? "border-accent bg-accent text-accent-fg"
              : "border-line-strong bg-surface text-transparent opacity-0 group-hover/card:opacity-100 hover:border-accent hover:text-accent focus-visible:opacity-100",
          )}
        >
          <Check className="size-3" strokeWidth={3} />
        </button>
      )}
      <button
        type="button"
        onClick={() => openTask(task.id)}
        className={cn(
          "flex w-full cursor-[inherit] flex-col gap-1.5 px-2.5 py-2 text-left transition-[padding] duration-150",
          canEdit && (done ? "pl-8" : "group-hover/card:pl-8"),
        )}
      >
        <span className={cn("text-sm leading-snug break-words", done && "text-fg-3")}>{task.title}</span>
        <CardBadges task={task} />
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
