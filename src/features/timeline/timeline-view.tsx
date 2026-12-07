"use client";

import { Check, ChevronLeft, ChevronRight, GripVertical, Plus } from "lucide-react";
import { useMemo, useOptimistic, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { useCan, useWorkspace } from "@/components/shell/workspace";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Select } from "@/components/ui/field";
import { PriorityIcon, PriorityTag, StatusIcon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { arrangeTasksAction, setCriticalPathAction, setTaskStatusAction } from "@/app/actions";
import { checkOff } from "@/lib/board";
import type { Task } from "@/lib/domain";
import { EmptyState } from "@/components/ui/misc";
import { useTaskDialog } from "@/features/tasks/task-dialog";
import { addDays, dayOfWeek, diffDays, formatDate, startOfWeek, toUTCDate } from "@/lib/dates";
import { arrowPath, barLabel, buildGantt, moveTo, withGanttOrder, type GanttBar } from "@/lib/gantt";
import { useRowDrag } from "./row-drag";

const ZOOMS = {
  weeks: { label: "Weeks", dayWidth: 36, days: 42, step: 7 },
  months: { label: "Months", dayWidth: 14, days: 120, step: 28 },
  season: { label: "Season", dayWidth: 6, days: 210, step: 56 },
} as const;
type Zoom = keyof typeof ZOOMS;
const ROW = 32;
const HEADER = 44;

/** Every project at once, grouped; the subteam filter and zoom sit at the top right. */
export function TimelineView({ criticalPath }: { criticalPath: boolean }) {
  const ws = useWorkspace();
  const { openTask, newTask } = useTaskDialog();
  const canCreate = useCan("task:create");
  const [zoom, setZoom] = useState<Zoom>("weeks");
  const [from, setFrom] = useState(() => addDays(startOfWeek(ws.today), -7));
  const [subteam, setSubteam] = useState("all");
  const [hideDone, setHideDone] = useState(false);
  const z = ZOOMS[zoom];
  const canEdit = useCan("task:write");
  const toast = useToast();
  const [, startTransition] = useTransition();
  // Ticking a task completes it on its board, landing on top of Completed like a tick on the board does.
  const [optimistic, setDone] = useOptimistic(ws.tasks, (all, { id, status }: { id: string; status: Task["status"] }) =>
    all.map((t) => (t.id === id ? { ...t, status } : t)),
  );
  const toggleDone = (task: Task) =>
    startTransition(async () => {
      const { status, order } = checkOff(task, ws.tasks.filter((t) => t.subteamId === task.subteamId));
      setDone({ id: task.id, status });
      const r = await setTaskStatusAction(task.id, status, order);
      if (!r.ok) toast(r.error, "error");
    });

  // A dropped row shows in its new place at once; if saving fails it slides back when the transition ends.
  const [arranged, arrange] = useOptimistic(optimistic, withGanttOrder);
  const save = (ids: string[]) =>
    startTransition(async () => {
      arrange(ids);
      const r = await arrangeTasksAction(ids);
      if (!r.ok) toast(r.error, "error");
    });
  // Team-wide: executives turn the critical path on or off for everyone.
  const [showCritical, setShowCritical] = useOptimistic(criticalPath);
  const toggleCritical = () =>
    startTransition(async () => {
      setShowCritical(!showCritical);
      const r = await setCriticalPathAction(!showCritical);
      if (!r.ok) toast(r.error, "error");
    });
  const scrollRef = useRef<HTMLDivElement>(null);
  const { drag, ghostRef, onPointerDown } = useRowDrag({ scrollRef, rowHeight: ROW, enabled: useCan("task:arrange"), onDrop: save });
  // Alt+Up and Alt+Down move the focused row, for the keyboard.
  const onRowKey = (e: KeyboardEvent, id: string, ids: string[]) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const i = ids.indexOf(id) + (e.key === "ArrowUp" ? -1 : 1);
    if (i >= 0 && i < ids.length) save(moveTo(ids, id, i));
  };

  const tasks = (drag ? withGanttOrder(arranged, drag.ids) : arranged).filter(
    (t) =>
      (subteam === "all" || t.subteamId === subteam) &&
      (!hideDone || t.status !== "completed"),
  );
  const layout = useMemo(() => buildGantt(tasks, ws.projects, from, z.days, ws.today, showCritical), [tasks, ws.projects, from, z.days, ws.today, showCritical]);
  const totalRows = layout.groups.reduce((n, g) => n + g.bars.length + 1, 0);
  const width = z.days * z.dayWidth;
  const todayX = diffDays(from, ws.today) * z.dayWidth;
  const days = Array.from({ length: z.days }, (_, i) => addDays(from, i));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 md:px-5">
        <div className="flex items-center">
          <Button size="icon" variant="ghost" aria-label="Earlier" onClick={() => setFrom(addDays(from, -z.step))}>
            <ChevronLeft />
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setFrom(addDays(startOfWeek(ws.today), -7))}>
            Today
          </Button>
          <Button size="icon" variant="ghost" aria-label="Later" onClick={() => setFrom(addDays(from, z.step))}>
            <ChevronRight />
          </Button>
        </div>
        <span className="text-sm font-medium">
          {formatDate(from)} to {formatDate(addDays(from, z.days - 1))}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Select aria-label="Subteam" value={subteam} onChange={(e) => setSubteam(e.target.value)} className="h-7 w-auto max-w-48 text-sm">
            <option value="all">All subteams</option>
            {ws.subteams.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <button
            type="button"
            aria-pressed={hideDone}
            onClick={() => setHideDone((h) => !h)}
            className={cn(
              "h-7 shrink-0 rounded-md border px-2.5 text-sm",
              hideDone ? "border-accent bg-accent-soft text-accent-text" : "border-line-strong text-fg-2 hover:bg-hover",
            )}
          >
            Hide completed
          </button>
          <button
            type="button"
            aria-pressed={showCritical}
            disabled={!canEdit}
            onClick={toggleCritical}
            title={canEdit ? "Show the critical path in red for everyone" : "Executives and mentors turn this on or off for the team"}
            className={cn(
              "h-7 shrink-0 rounded-md border px-2.5 text-sm disabled:cursor-default disabled:opacity-60",
              showCritical ? "border-danger bg-danger-soft text-danger" : "border-line-strong text-fg-2 enabled:hover:bg-hover",
            )}
          >
            Critical path
          </button>
          <div role="group" aria-label="Zoom" className="flex rounded-md border border-line-strong p-0.5">
            {(Object.keys(ZOOMS) as Zoom[]).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={zoom === k}
                onClick={() => setZoom(k)}
                className={cn("h-6 rounded px-2 text-xs", zoom === k ? "bg-active font-medium text-fg" : "text-fg-2 hover:text-fg")}
              >
                {ZOOMS[k].label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {totalRows === 0 ? (
        <EmptyState
          className="px-3 md:px-5"
          title="Nothing scheduled in this range"
          body={
            layout.unscheduled + layout.outOfRange > 0
              ? `${layout.outOfRange} tasks fall outside these dates and ${layout.unscheduled} have no dates. Give tasks a start or due date to place them on the timeline.`
              : "Tasks with a start or due date appear here, grouped by project."
          }
        />
      ) : (
        <div ref={scrollRef} className="scroll-quiet relative min-h-0 flex-1 overflow-auto" data-testid="gantt">
          <div className="relative flex" style={{ width: width + 1, minWidth: "100%" }}>
            {/* Left: task names, sticky while scrolling sideways */}
            <div className="sticky left-0 z-10 w-36 shrink-0 border-r border-line bg-canvas sm:w-72">
              <div style={{ height: HEADER }} className="border-b border-line" />
              <div className="relative" style={{ height: totalRows * ROW }}>
                {layout.groups.map((g) => {
                  const ids = g.bars.map((b) => b.task.id);
                  const headerRow = g.bars[0].row - 1;
                  return [
                    <div
                      key={`g-${g.id}`}
                      id={`project-${g.id}`}
                      data-group={g.id}
                      style={{ top: headerRow * ROW, height: ROW }}
                      className="group/row absolute inset-x-0 flex scroll-mt-12 items-center border-b border-line bg-sidebar pr-1 pl-3 text-xs font-semibold text-fg-2"
                    >
                      <span className="truncate">{g.name}</span>
                      {canCreate && (
                        <button
                          type="button"
                          aria-label={`Add task to ${g.name}`}
                          title="Add task"
                          onClick={() => newTask({ projectId: g.id === "none" ? undefined : g.id, subteamId: subteam === "all" ? undefined : subteam })}
                          className="ml-auto grid size-6 shrink-0 place-items-center rounded text-fg-3 hover:bg-active hover:text-fg"
                        >
                          <Plus className="size-3.5" />
                        </button>
                      )}
                    </div>,
                    ...g.bars.map((b) => {
                      const done = b.task.status === "completed";
                      const dragging = drag?.id === b.task.id;
                      return (
                        <div
                          key={b.task.id}
                          style={{ top: b.row * ROW, height: ROW }}
                          onPointerDown={(e) => onPointerDown(e, b.task.id, g.id, ids, () => document.querySelector(`[data-group="${g.id}"]`))}
                          className={cn(
                            "group/task absolute inset-x-0 flex touch-manipulation items-center gap-2 border-b border-line pr-2 pl-3 text-sm transition-[top] duration-150 ease-out select-none hover:bg-hover",
                            drag && "pointer-events-none",
                            dragging && "z-[1] bg-accent-soft outline-2 -outline-offset-2 outline-accent outline-dashed [&>*]:opacity-30",
                          )}
                        >
                          <GripVertical aria-hidden className="absolute left-0 size-3 text-fg-3 opacity-0 group-hover/task:opacity-100" />
                          {canEdit ? (
                            <button
                              type="button"
                              role="checkbox"
                              data-no-drag
                              aria-checked={done}
                              aria-label={done ? `Mark ${b.task.title} not done` : `Mark ${b.task.title} done`}
                              onClick={() => toggleDone(b.task)}
                              className={cn(
                                "grid size-3.5 shrink-0 place-items-center rounded-full border transition-colors",
                                done ? "border-accent bg-accent text-accent-fg" : "border-line-strong hover:border-accent",
                              )}
                            >
                              {done && <Check className="size-2.5" strokeWidth={3.5} />}
                            </button>
                          ) : (
                            <StatusIcon status={b.task.status} />
                          )}
                          <button
                            type="button"
                            onClick={() => openTask(b.task.id)}
                            onKeyDown={(e) => onRowKey(e, b.task.id, ids)}
                            aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                            className={cn("min-w-0 flex-1 truncate text-left", b.critical && "text-danger", done && "text-fg-3 line-through decoration-fg-3/50")}
                            title={b.critical ? "On the critical path: any delay here delays the project" : undefined}
                          >
                            {b.task.title}
                          </button>
                          {!done && b.dependents >= 2 ? (
                            <span className="shrink-0 rounded bg-danger px-1.5 py-px text-2xs font-semibold text-white" title={`${b.dependents} tasks are waiting on this`}>
                              <span className="sm:hidden">!!</span>
                              <span className="hidden sm:inline">Extremely urgent</span>
                            </span>
                          ) : (
                            !done && (
                              <>
                                <PriorityIcon priority={b.task.priority} className="sm:hidden" />
                                <PriorityTag priority={b.task.priority} className="hidden sm:block" />
                              </>
                            )
                          )}
                        </div>
                      );
                    }),
                  ];
                })}
              </div>
            </div>

            {/* Right: date grid and bars */}
            <div className="relative" style={{ width }}>
              <DateHeader days={days} dayWidth={z.dayWidth} today={ws.today} />
              <div className="relative" style={{ height: totalRows * ROW }}>
                {days.map((d, i) =>
                  dayOfWeek(d) === 0 || dayOfWeek(d) === 6 ? (
                    <div key={d} className="absolute inset-y-0 bg-hover/50" style={{ left: i * z.dayWidth, width: z.dayWidth }} />
                  ) : null,
                )}
                {Array.from({ length: totalRows }, (_, r) => (
                  <div key={r} className="absolute inset-x-0 border-b border-line" style={{ top: (r + 1) * ROW - 1 }} />
                ))}
                {todayX >= 0 && todayX < width && (
                  <div className="absolute inset-y-0 z-[1] w-px bg-accent" style={{ left: todayX + z.dayWidth / 2 }} aria-hidden />
                )}
                <Dependencies layout={layout.dependencies} dayWidth={z.dayWidth} width={width} height={totalRows * ROW} />
                {layout.groups.flatMap((g) => g.bars).map((b) => (
                  <Bar key={b.task.id} bar={b} dayWidth={z.dayWidth} onOpen={() => openTask(b.task.id)} />
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
      {drag && (
        <div
          ref={ghostRef}
          aria-hidden
          className="pointer-events-none fixed top-0 left-0 z-50 flex w-36 -rotate-1 items-center rounded-md border border-line-strong bg-surface px-3 text-sm font-medium shadow-lg sm:w-72"
          style={{ height: ROW }}
        >
          <span className="truncate">{ws.lookup.task(drag.id)?.title}</span>
        </div>
      )}
      {(layout.unscheduled > 0 || layout.outOfRange > 0) && totalRows > 0 && (
        <p className="border-t border-line px-3 py-2 text-xs text-fg-3 md:px-5">
          {layout.outOfRange > 0 && `${layout.outOfRange} outside this range. `}
          {layout.unscheduled > 0 && `${layout.unscheduled} without dates.`}
        </p>
      )}
    </div>
  );
}

function DateHeader({ days, dayWidth, today }: { days: string[]; dayWidth: number; today: string }) {
  const months: { label: string; start: number; span: number }[] = [];
  days.forEach((d, i) => {
    const label = formatDate(d, "month");
    const last = months.at(-1);
    if (last?.label === label) last.span++;
    else months.push({ label, start: i, span: 1 });
  });
  return (
    <div className="sticky top-0 z-[2] border-b border-line bg-canvas" style={{ height: HEADER }}>
      <div className="relative h-5">
        {months.map((m) => (
          <span key={m.label} className="absolute top-1 truncate px-1.5 text-xs font-medium" style={{ left: m.start * dayWidth, width: m.span * dayWidth }}>
            {/* A month with only a few days showing gets its short name instead of a cut-off one. */}
            {m.span * dayWidth < 110 ? m.label.split(" ")[0].slice(0, 3) : m.label}
          </span>
        ))}
      </div>
      <div className="relative h-6">
        {days.map((d, i) => {
          const date = toUTCDate(d).getUTCDate();
          // Every day when zoomed in, Mondays at month zoom, the 1st and 15th at season zoom.
          const show = dayWidth >= 24 || (dayWidth >= 10 ? dayOfWeek(d) === 1 : date === 1 || date === 15);
          if (!show) return null;
          return (
            <span
              key={d}
              className={cn("tabular absolute top-1 text-center text-2xs", d === today ? "font-semibold text-accent-text" : "text-fg-3")}
              style={{ left: i * dayWidth, width: Math.max(dayWidth, 24) }}
            >
              {toUTCDate(d).getUTCDate()}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function Bar({ bar, dayWidth, onOpen }: { bar: GanttBar; dayWidth: number; onOpen: () => void }) {
  const ws = useWorkspace();
  const color = bar.critical ? "var(--danger)" : `var(--sub-${ws.lookup.subteam(bar.task.subteamId)?.color ?? "slate"})`;
  const done = bar.task.status === "completed";
  const top = bar.row * ROW + 7;
  const s = bar.task.startDate;
  const d = bar.task.dueDate;
  const dates = s && d && s !== d ? `${formatDate(s)} to ${formatDate(d)}` : s && d ? formatDate(d) : d ? `due ${formatDate(d)}` : `starts ${formatDate(s!)}`;
  const label = `${bar.task.title}, ${dates}${bar.critical ? ", on the critical path" : ""}${bar.overdue ? ", overdue" : ""}${done ? ", completed" : ""}`;
  // Titles that do not fit sit to the right of the bar, where nothing else is drawn on that row.
  const outside = (left: number, fontSize = 11) => (
    <span
      aria-hidden
      className={cn("pointer-events-none absolute z-[3] truncate font-medium whitespace-nowrap transition-[top] duration-150 ease-out", done ? "text-fg-3" : "text-fg-2")}
      style={{ left, top, height: ROW - 14, lineHeight: `${ROW - 14}px`, fontSize, maxWidth: 320 }}
    >
      {bar.task.title}
    </span>
  );

  if (bar.milestone) {
    const size = 14;
    const x = bar.start * dayWidth + dayWidth / 2;
    return (
      <>
        <button
          type="button"
          onClick={onOpen}
          aria-label={label}
          title={label}
          className="absolute z-[3] rotate-45 rounded-[2px] border-2 transition-[transform,top] duration-150 ease-out hover:scale-110"
          style={{
            left: x - size / 2,
            top: top + 2,
            width: size,
            height: size,
            borderColor: bar.overdue ? "var(--danger)" : color,
            background: done ? color : bar.overdue ? "var(--danger-soft)" : "var(--surface)",
          }}
        />
        {outside(x + size / 2 + 6)}
      </>
    );
  }
  const left = bar.start * dayWidth + 1;
  const width = (bar.end - bar.start + 1) * dayWidth - 2;
  const fit = barLabel(bar.task.title, width - (done ? 14 : 0));
  return (
    <>
      <button
        type="button"
        onClick={onOpen}
        aria-label={label}
        title={label}
        className={cn(
          "absolute z-[3] flex items-center gap-1 overflow-hidden px-1.5 text-left font-medium text-white transition-[filter,top] duration-150 ease-out hover:brightness-110",
          bar.clippedStart ? "rounded-l-none" : "rounded-l-[5px]",
          bar.clippedEnd ? "rounded-r-none" : "rounded-r-[5px]",
          done && "opacity-55",
          bar.overdue && "ring-2 ring-danger ring-offset-1 ring-offset-canvas",
        )}
        style={{ left, width, top, height: ROW - 14, background: color, fontSize: fit.fontSize }}
      >
        {done && <Check className="size-3 shrink-0" />}
        {fit.inside && <span className="truncate">{bar.task.title}</span>}
      </button>
      {!fit.inside && outside(left + width + 6)}
    </>
  );
}

/**
 * Finish-to-start arrows from a task to the ones waiting on it, drawn straight (see arrowPath).
 * A dependency that ends on or after its dependent's start is a scheduling conflict and is drawn in red,
 * as are the links of the critical path.
 */
function Dependencies({
  layout,
  dayWidth,
  width,
  height,
}: {
  layout: { from: GanttBar; to: GanttBar }[];
  dayWidth: number;
  width: number;
  height: number;
}) {
  if (layout.length === 0) return null;
  return (
    <svg className="pointer-events-none absolute inset-0 z-[2] text-fg-2" width={width} height={height} aria-hidden>
      <defs>
        {(["fg", "late"] as const).map((k) => (
          <marker key={k} id={`dep-arrow-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0 1 9 5 0 9z" fill={k === "late" ? "var(--danger)" : "currentColor"} />
          </marker>
        ))}
      </defs>
      {layout.map(({ from, to }) => {
        // Several arrows into one bar arrive a few pixels apart, so each keeps its own arrowhead.
        const into = layout.filter((l) => l.to === to);
        const spread = (into.findIndex((l) => l.from === from) - (into.length - 1) / 2) * 5;
        const d = arrowPath(from, to, dayWidth, ROW, spread);
        // Red for a scheduling conflict, and along the critical path.
        const late = (from.critical && to.critical) || Boolean(from.task.dueDate && to.task.startDate && from.task.dueDate >= to.task.startDate);
        return (
          <path
            key={`${from.task.id}-${to.task.id}`}
            d={d}
            fill="none"
            stroke={late ? "var(--danger)" : "currentColor"}
            strokeWidth="1.5"
            strokeLinejoin="round"
            markerEnd={`url(#dep-arrow-${late ? "late" : "fg"})`}
          />
        );
      })}
    </svg>
  );
}
