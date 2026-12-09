"use client";

import { Check, ChevronRight, Columns3, List, Plus, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { setTaskStatusAction, setTaskViewAction } from "@/app/actions";
import { useCan, useWorkspace } from "@/components/shell/workspace";
import { cn } from "@/components/ui/cn";
import { StatusIcon } from "@/components/ui/icons";
import { EmptyState } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { checkOff, orderBetween } from "@/lib/board";
import { STATUS_LABELS, TASK_STATUSES, type Task, type TaskStatus } from "@/lib/domain";
import { DEFAULT_FILTER, filterTasks, sortTasks } from "@/lib/task-filters";
import { useBoardDrag } from "./board-drag";
import { CardBadges } from "./card-badges";
import { CARD_MENU_ID, CardMenu, pointAt, type CardMenuTarget } from "./card-menu";
import { Composer } from "./composer";
import { QuickAdd } from "./quick-add";
import { useTaskDialog } from "./task-dialog";
import { TaskRow } from "./task-row";

export type View = "board" | "list";
/** Where the composer sits: after the card with this order, or at the top when null. */
type ComposerAt = { status: TaskStatus; after: number | null };
const LIST_ORDER: TaskStatus[] = ["in_progress", "blocked", "not_started", "completed"];

/** True when the user is typing, so single-key shortcuts stay out of the way. */
export const isTyping = (e: KeyboardEvent) =>
  e.target instanceof HTMLElement && (e.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName));

/** Runs a state update inside a view transition when the browser supports it and motion is allowed. */
function animate(update: () => void) {
  if (!document.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return update();
  document.startViewTransition(() => flushSync(update));
}

type Override = { status: TaskStatus; order: number; base: number };

export function TaskBoard({ subteamId, initialView = "board" }: { subteamId: string; initialView?: View }) {
  const ws = useWorkspace();
  const canEdit = useCan("task:write");
  const canCreate = useCan("task:create");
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
    const { status, order } = checkOff(task, tasks);
    move(task, status, order, true);
  };

  useEffect(() => {
    if (!canCreate) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "n" || e.key === "c") && !e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(e)) {
        e.preventDefault();
        setView("board");
        setComposer({ status: "not_started", after: null });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canCreate]);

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

      {tasks.length === 0 && !canCreate ? (
        <EmptyState className="px-3 md:px-5" title="No tasks on this board yet" body="Executives add tasks here. Check back later." />
      ) : view === "board" ? (
        <Board
          tasks={visible}
          subteamId={subteamId}
          canEdit={canEdit}
          canCreate={canCreate}
          composer={composer}
          setComposer={setComposer}
          onMove={move}
          onToggleDone={toggleDone}
        />
      ) : (
        <ListView tasks={sortTasks(visible, "due")} subteamId={subteamId} canCreate={canCreate} />
      )}
    </div>
  );
}

function Board({
  tasks,
  subteamId,
  canEdit,
  canCreate,
  composer,
  setComposer,
  onMove,
  onToggleDone,
}: {
  tasks: Task[];
  subteamId: string;
  canEdit: boolean;
  canCreate: boolean;
  composer: ComposerAt | null;
  setComposer: (c: ComposerAt | null) => void;
  onMove: (task: Task, status: TaskStatus, order: number) => void;
  onToggleDone: (task: Task) => void;
}) {
  const boardRef = useRef<HTMLDivElement>(null);
  const columns = TASK_STATUSES.map((status) =>
    tasks.filter((t) => t.status === status).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt),
  );
  const { drag, ghostRef, onPointerDown } = useBoardDrag({
    boardRef,
    enabled: canEdit,
    onDrop: (id, column, index) => {
      const task = tasks.find((t) => t.id === id);
      const others = columns[column].filter((t) => t.id !== id);
      if (task) onMove(task, TASK_STATUSES[column], orderBetween(others[index - 1]?.order, others[index]?.order));
    },
  });
  const dragged = drag ? tasks.find((t) => t.id === drag.id) : undefined;

  const [menu, setMenu] = useState<CardMenuTarget | null>(null);
  const endOf = (status: TaskStatus) => orderBetween(columns[TASK_STATUSES.indexOf(status)].at(-1)?.order, undefined);
  const openMenu = (task: Task, anchor: CardMenuTarget["anchor"], returnFocus: HTMLElement | null, held = false) => {
    const column = columns[TASK_STATUSES.indexOf(task.status)];
    const next = column[column.findIndex((t) => t.id === task.id) + 1];
    flushSync(() => setMenu({ task, anchor, returnFocus, orderAfter: orderBetween(task.order, next?.order) }));
    const el = document.getElementById(CARD_MENU_ID);
    if (el?.matches(":popover-open")) el.hidePopover();
    // On a Mac the menu event fires on mouse-down. A popover opened then is dismissed by the mouse-up that
    // follows, so wait for the button to be released.
    if (held) window.addEventListener("pointerup", () => setTimeout(() => el?.showPopover()), { once: true, capture: true });
    else el?.showPopover();
  };

  return (
    <div ref={boardRef} className="scroll-quiet flex min-h-0 flex-1 items-start gap-3 overflow-x-auto p-3 md:px-5">
      {TASK_STATUSES.map((status, c) => {
        const column = columns[c];
        // Indexes for drops and the composer count only the cards that stay put.
        const others = drag ? column.filter((t) => t.id !== drag.id) : column;
        const dropIndex = drag?.column === c ? drag.index : null;
        const after = composer?.after ?? null;
        const composerIndex = composer?.status === status ? others.filter((t) => after !== null && t.order <= after).length : null;
        const afterIndex = (i: number) => others[i - 1]?.order ?? null;
        const orderAt = (index: number) => orderBetween(others[index - 1]?.order, others[index]?.order);

        const composerEl = composerIndex !== null && (
          <li key="composer">
            <Composer
              subteamId={subteamId}
              status={status}
              order={orderAt(composerIndex)}
              onCreated={(order) => setComposer({ status, after: order })}
              onClose={() => setComposer(null)}
            />
          </li>
        );
        const placeholder = <li key="drop" aria-hidden className="shrink-0 rounded-md bg-active" style={{ height: drag?.height }} />;

        const items: React.ReactNode[] = [];
        let i = 0;
        for (const t of column) {
          const isDragged = t.id === drag?.id;
          if (!isDragged) {
            if (dropIndex === i) items.push(placeholder);
            if (composerIndex === i) items.push(composerEl);
          }
          const at = i;
          items.push(
            <Card
              key={t.id}
              task={t}
              canEdit={canEdit}
              hidden={isDragged}
              onInsertAbove={canCreate && !drag && composerIndex !== at ? () => setComposer({ status, after: afterIndex(at) }) : undefined}
              onToggleDone={() => onToggleDone(t)}
              onPointerDown={(e) => onPointerDown(e, t.id)}
              onMenu={drag ? undefined : (anchor, returnFocus, held) => openMenu(t, anchor, returnFocus, held)}
            />,
          );
          if (!isDragged) i++;
        }
        if (dropIndex === others.length) items.push(placeholder);
        if (composerIndex === others.length) items.push(composerEl);

        return (
          <section
            key={status}
            data-column={status}
            aria-label={STATUS_LABELS[status]}
            className="flex max-h-full w-72 shrink-0 flex-col rounded-lg border border-line bg-column xl:w-auto xl:min-w-60 xl:flex-1"
          >
            <h2 className="flex h-9 shrink-0 items-center gap-2 pr-1.5 pl-3 text-xs font-medium text-fg-2">
              <StatusIcon status={status} />
              {STATUS_LABELS[status]}
              <span className="tabular text-fg-3">{column.length}</span>
            </h2>
            <ul className="scroll-quiet flex min-h-2 flex-col gap-1.5 overflow-y-auto px-1.5 py-0.5">{items}</ul>
            {canCreate && composerIndex === null ? (
              <button
                type="button"
                onClick={() => setComposer({ status, after: afterIndex(others.length) })}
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
      <CardMenu target={menu} onMove={(task, status) => task.status !== status && onMove(task, status, endOf(status))} />
      {drag &&
        dragged &&
        createPortal(
          <div
            ref={ghostRef}
            aria-hidden
            className="pointer-events-none fixed top-0 left-0 z-50 rounded-md border border-line-strong bg-surface shadow-lg"
            style={{ width: drag.width, transform: "translate(-9999px, 0)" }}
          >
            <CardFace task={dragged} />
          </div>,
          document.body,
        )}
    </div>
  );
}

/** Hit area just above a card: a deliberate hover (about 0.7s) shows where a new card would go, clicking opens the composer there. */
function InsertAbove({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden
      data-no-drag
      onClick={onClick}
      className="group/gap absolute inset-x-3 -top-1 z-10 flex h-2 cursor-pointer items-center opacity-0 transition-opacity delay-700 hover:opacity-100"
    >
      <span className="h-0.5 flex-1 rounded-full bg-accent" />
      <span className="ml-1 grid size-3.5 place-items-center rounded-full bg-accent text-accent-fg">
        <Plus className="size-2.5" strokeWidth={3} />
      </span>
    </button>
  );
}

function Card({
  task,
  canEdit,
  hidden,
  onInsertAbove,
  onToggleDone,
  onPointerDown,
  onMenu,
}: {
  task: Task;
  canEdit: boolean;
  hidden: boolean;
  onInsertAbove?: () => void;
  onToggleDone: () => void;
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  /** Opens the card's menu at a point or under the card, then returns focus to the given element. */
  onMenu?: (anchor: CardMenuTarget["anchor"], returnFocus: HTMLElement | null, held?: boolean) => void;
}) {
  const { openTask } = useTaskDialog();
  const done = task.status === "completed";

  return (
    <li
      data-task-id={task.id}
      data-dragging={hidden || undefined}
      onPointerDown={onPointerDown}
      onContextMenu={(e) => {
        if (!onMenu) return;
        e.preventDefault();
        // On touch screens a long press drags the card instead.
        if ((e.nativeEvent as PointerEvent).pointerType === "touch") return;
        onMenu(pointAt(e.clientX, e.clientY), e.currentTarget.querySelector<HTMLElement>("[data-open-card]"), e.buttons !== 0);
      }}
      className={cn(
        "group/card relative shrink-0 rounded-md border border-line bg-surface shadow-[0_1px_1px_rgb(0_0_0/0.04)] select-none [-webkit-touch-callout:none] hover:border-line-strong",
        canEdit && "cursor-grab",
        hidden && "hidden",
      )}
    >
      {onInsertAbove && <InsertAbove onClick={onInsertAbove} />}
      {canEdit && (
        <button
          type="button"
          role="checkbox"
          data-no-drag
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
        data-open-card
        aria-keyshortcuts="Shift+F10"
        onClick={() => openTask(task.id)}
        onKeyDown={(e) => {
          if (!onMenu || !(e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))) return;
          e.preventDefault();
          onMenu(e.currentTarget.closest("li")!, e.currentTarget);
        }}
        className={cn("block w-full cursor-[inherit] text-left transition-[padding] duration-150", canEdit && (done ? "pl-5.5" : "group-hover/card:pl-5.5"))}
      >
        <CardFace task={task} />
      </button>
    </li>
  );
}

/** What a card shows; shared by the card and the drag ghost. */
function CardFace({ task }: { task: Task }) {
  return (
    <span className="flex flex-col gap-1.5 px-2.5 py-2">
      <span className={cn("text-sm leading-snug break-words", task.status === "completed" && "text-fg-3")}>{task.title}</span>
      <CardBadges task={task} />
    </span>
  );
}

function ListView({ tasks, subteamId, canCreate }: { tasks: Task[]; subteamId: string; canCreate: boolean }) {
  const [showDone, setShowDone] = useState(false);
  return (
    <div>
      {canCreate && <QuickAdd subteamId={subteamId} className="border-b border-line px-1.5 py-1 md:px-3.5" />}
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
