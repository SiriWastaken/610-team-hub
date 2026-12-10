"use client";

import { CalendarRange, Check, ChevronLeft, ChevronRight, GripVertical, Plus } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useOptimistic, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { useCan, useWorkspace } from "@/components/shell/workspace";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { DatePicker } from "@/components/ui/date-picker";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/field";
import { PhasesPanel } from "@/features/admin/admin-panels";
import { PriorityIcon, PriorityTag, StatusIcon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { arrangeTasksAction, setTaskStatusAction } from "@/app/actions";
import { checkOff } from "@/lib/board";
import type { Phase, Task } from "@/lib/domain";
import { EmptyState } from "@/components/ui/misc";
import { useTaskDialog } from "@/features/tasks/task-dialog";
import { addDays, addMonths, dayOfWeek, diffDays, formatDate, startOfMonth, startOfWeek, toUTCDate } from "@/lib/dates";
import { arrowPath, barLabel, buildGantt, fitRange, moveTo, withGanttOrder, type GanttBar } from "@/lib/gantt";
import { useRowDrag } from "./row-drag";

const ZOOMS = {
  weeks: { label: "Weeks", dayWidth: 36, days: 42, step: 7 },
  months: { label: "Months", dayWidth: 14, days: 120, step: 28 },
  season: { label: "Season", dayWidth: 6, days: 210, step: 0 },
} as const;
/** "All" fits every dated task on one screen, however far apart they are. */
type Zoom = keyof typeof ZOOMS | "all" | "custom";
/** The longest custom range, so a mistyped year cannot build millions of days. */
const MAX_CUSTOM_DAYS = 1100;
/** Season zoom always spans Jan 5 to May 10 of the season year (the next one once May is over). */
function seasonRange(today: string) {
  const year = Number(today.slice(0, 4)) + (today.slice(5) > "05-10" ? 1 : 0);
  return { from: `${year}-01-05`, to: `${year}-05-10` };
}
const ROW = 32;
const HEADER = 44;
/** The phase strip under the month names. */
const PHASE_STRIP = 18;
const tint = (color: string, percent: number) => `color-mix(in srgb, var(--sub-${color}) ${percent}%, transparent)`;

/** Every project at once, grouped; the subteam filter and zoom sit at the top right. */
export function TimelineView() {
  const ws = useWorkspace();
  const { openTask, newTask } = useTaskDialog();
  const canCreate = useCan("task:create");
  const params = useSearchParams();
  const [zoom, setZoom] = useState<Zoom>("weeks");
  const [custom, setCustom] = useState<{ from: string; to: string }>({ from: "", to: "" });
  const [from, setFrom] = useState(() => addDays(startOfWeek(ws.today), -7));
  const [subteam, setSubteam] = useState("all");
  const [project, setProject] = useState(() => {
    const id = params.get("project");
    return id && ws.projects.some((p) => p.id === id) ? id : "all";
  });
  const [byPhase, setByPhase] = useState(false);
  const [editPhases, setEditPhases] = useState(false);
  const canPhases = useCan("phase:manage");
  const [hideDone, setHideDone] = useState(false);
  const phases = ws.phases;
  // The width available to the date grid, for the All zoom.
  const rootRef = useRef<HTMLDivElement>(null);
  const [viewWidth, setViewWidth] = useState(0);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setViewWidth(el.clientWidth));
    watch.observe(el);
    setViewWidth(el.clientWidth);
    return () => watch.disconnect();
  }, []);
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
      (project === "all" || t.projectId === project) &&
      (!hideDone || t.status !== "completed"),
  );
  const season = seasonRange(ws.today);
  const fit = zoom === "all" ? fitRange(tasks, ws.today) : null;
  const range =
    fit ??
    (zoom === "custom"
      ? { from: custom.from, days: Math.min(MAX_CUSTOM_DAYS, diffDays(custom.from, custom.to) + 1) }
      : zoom === "season"
      ? { from: season.from, days: diffDays(season.from, season.to) + 1 }
      : { from, days: ZOOMS[zoom as keyof typeof ZOOMS].days });
  const nameWidth = viewWidth >= 640 ? 288 : 144;
  const fitted = Math.max(0.05, (viewWidth - nameWidth - 2) / range.days);
  const dayWidth = fit ? fitted : zoom === "custom" ? Math.min(36, Math.max(2, fitted)) : ZOOMS[zoom as keyof typeof ZOOMS].dayWidth;
  const grouping = byPhase && phases.length > 0 ? phases : undefined;
  const layout = useMemo(
    () => buildGantt(tasks, ws.projects, range.from, range.days, ws.today, grouping),
    [tasks, ws.projects, range.from, range.days, ws.today, grouping],
  );
  const totalRows = layout.groups.reduce((n, g) => n + g.bars.length + 1, 0);
  const width = range.days * dayWidth;
  const todayX = diffDays(range.from, ws.today) * dayWidth;
  const header = HEADER + (phases.length > 0 ? PHASE_STRIP : 0);
  const step = zoom === "all" || zoom === "custom" ? 0 : ZOOMS[zoom].step;
  const label = `${formatDate(range.from)} to ${formatDate(addDays(range.from, range.days - 1))}`;

  return (
    <div ref={rootRef} className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 md:px-5">
        <div className="flex items-center">
          <Button size="icon" variant="ghost" aria-label="Earlier" disabled={!step} onClick={() => setFrom(addDays(from, -step))}>
            <ChevronLeft />
          </Button>
          <Button size="sm" variant="ghost" disabled={!step} onClick={() => setFrom(addDays(startOfWeek(ws.today), -7))}>
            Today
          </Button>
          <Button size="icon" variant="ghost" aria-label="Later" disabled={!step} onClick={() => setFrom(addDays(from, step))}>
            <ChevronRight />
          </Button>
        </div>
        {zoom === "custom" ? (
          <div className="flex items-center gap-1.5 text-sm">
            <DatePicker id="tl-from" label="Start date" clearable={false} variant="quiet" value={custom.from} onChange={(v) => v && setCustom({ from: v, to: v > custom.to ? v : custom.to })} />
            to
            <DatePicker id="tl-to" label="End date" clearable={false} variant="quiet" value={custom.to} min={custom.from} onChange={(v) => v && setCustom({ ...custom, to: v })} />
          </div>
        ) : (
          <span className="text-sm font-medium">{label}</span>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Select aria-label="Subteam" value={subteam} onChange={(e) => setSubteam(e.target.value)} className="h-7 w-auto max-w-48 text-sm">
            <option value="all">All subteams</option>
            {ws.subteams.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <Select aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)} className="h-7 w-auto max-w-48 text-sm">
            <option value="all">All projects</option>
            {ws.projects
              .filter((p) => !p.archived)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </Select>
          {canPhases && (
            <Button size="sm" variant="ghost" onClick={() => setEditPhases(true)}>
              <CalendarRange />
              Phases
            </Button>
          )}
          {phases.length > 0 && (
            <button
              type="button"
              aria-pressed={byPhase}
              onClick={() => setByPhase((b) => !b)}
              className={cn(
                "h-7 shrink-0 rounded-md border px-2.5 text-sm",
                byPhase ? "border-accent bg-accent-soft text-accent-text" : "border-line-strong text-fg-2 hover:bg-hover",
              )}
            >
              By phase
            </button>
          )}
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
          <div role="group" aria-label="Zoom" className="flex rounded-md border border-line-strong p-0.5">
            {([...Object.keys(ZOOMS), "all", "custom"] as Zoom[]).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={zoom === k}
                onClick={() => {
                  if (k === "custom" && !custom.from) setCustom({ from: range.from, to: addDays(range.from, range.days - 1) });
                  setZoom(k);
                }}
                className={cn("h-6 rounded px-2 text-xs", zoom === k ? "bg-active font-medium text-fg" : "text-fg-2 hover:text-fg")}
              >
                {k === "all" ? "All" : k === "custom" ? "Custom" : ZOOMS[k].label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {editPhases && (
        <Dialog open onClose={() => setEditPhases(false)} title="Season phases" footer={<Button onClick={() => setEditPhases(false)}>Done</Button>}>
          <PhasesPanel id="timeline-phases" />
        </Dialog>
      )}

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
              <div style={{ height: header }} className="border-b border-line" />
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
                      {canCreate && !grouping && (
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
              <DateHeader from={range.from} days={range.days} dayWidth={dayWidth} today={ws.today} phases={phases} />
              <div className="relative" style={{ height: totalRows * ROW }}>
                {phases.map((p) => {
                  const [a, b] = [Math.max(0, diffDays(range.from, p.startDate)), Math.min(range.days, diffDays(range.from, p.endDate) + 1)];
                  return b > a ? <div key={p.id} className="absolute inset-y-0" style={{ left: a * dayWidth, width: (b - a) * dayWidth, background: tint(p.color, 7) }} /> : null;
                })}
                {dayWidth >= 4 &&
                  Array.from({ length: range.days }, (_, i) => [i, addDays(range.from, i)] as const).map(([i, d]) =>
                    dayOfWeek(d) === 0 || dayOfWeek(d) === 6 ? (
                      <div key={d} className="absolute inset-y-0 bg-hover/50" style={{ left: i * dayWidth, width: dayWidth }} />
                    ) : null,
                  )}
                {Array.from({ length: totalRows }, (_, r) => (
                  <div key={r} className="absolute inset-x-0 border-b border-line" style={{ top: (r + 1) * ROW - 1 }} />
                ))}
                {todayX >= 0 && todayX < width && (
                  <div className="absolute inset-y-0 z-[1] w-px bg-accent" style={{ left: todayX + dayWidth / 2 }} aria-hidden />
                )}
                <Dependencies layout={layout.dependencies} dayWidth={dayWidth} width={width} height={totalRows * ROW} />
                {layout.groups.flatMap((g) => g.bars).map((b) => (
                  <Bar key={b.task.id} bar={b} dayWidth={dayWidth} onOpen={() => openTask(b.task.id)} />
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

function DateHeader({ from, days, dayWidth, today, phases }: { from: string; days: number; dayWidth: number; today: string; phases: Phase[] }) {
  // One entry per month, stepping by month so a range of decades stays cheap.
  const months: { label: string; start: number; span: number; january: boolean }[] = [];
  for (let m = startOfMonth(from); diffDays(from, m) < days; m = addMonths(m, 1)) {
    const start = Math.max(0, diffDays(from, m));
    months.push({ label: formatDate(m, "month"), start, span: Math.min(days, diffDays(from, addMonths(m, 1))) - start, january: m.slice(5, 7) === "01" });
  }
  // Days are numbered only when they are wide enough to read.
  const ticks = dayWidth >= 4 ? Array.from({ length: days }, (_, i) => [i, addDays(from, i)] as const) : [];
  return (
    <div className="sticky top-0 z-[2] border-b border-line bg-canvas" style={{ height: HEADER + (phases.length > 0 ? PHASE_STRIP : 0) }}>
      <div className="relative h-5">
        {months.map((m) => {
          const room = m.span * dayWidth;
          // Too narrow for a name: the short name, with the year on January; too narrow for that: nothing.
          const text = room >= 110 ? m.label : room >= 26 ? m.label.split(" ")[0].slice(0, 3) + (m.january ? ` ${m.label.slice(-4)}` : "") : "";
          return (
            <span key={m.start} className="absolute top-1 truncate px-1.5 text-xs font-medium" style={{ left: m.start * dayWidth, width: room }}>
              {text}
            </span>
          );
        })}
      </div>
      {phases.length > 0 && (
        <div className="relative" style={{ height: PHASE_STRIP }}>
          {phases.map((p) => {
            const [a, b] = [Math.max(0, diffDays(from, p.startDate)), Math.min(days, diffDays(from, p.endDate) + 1)];
            if (b <= a) return null;
            return (
              <div key={p.id} className="group absolute top-0.5 hover:z-10" style={{ left: a * dayWidth, width: (b - a) * dayWidth - 1 }}>
                <span className="block truncate rounded-sm px-1.5 text-2xs leading-4 font-medium" style={{ background: tint(p.color, 30), color: "var(--fg)" }}>
                  {p.name}
                </span>
                <div role="tooltip" className="pointer-events-none absolute top-full left-0 mt-1 hidden w-max max-w-64 rounded-md border border-line-strong bg-surface px-2.5 py-1.5 text-xs shadow-lg group-hover:block">
                  <div className="font-medium text-fg">{p.name}</div>
                  <div className="tabular text-fg-2">
                    {formatDate(p.startDate)} to {formatDate(p.endDate)}, {p.endDate.slice(0, 4)}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="relative h-6">
        {ticks.map(([i, d]) => {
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
              {date}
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
  const width = Math.max(3, (bar.end - bar.start + 1) * dayWidth - 2);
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
 * Flowchart-style connectors from a task to the ones waiting on it: thin right-angle steps (see arrowPath),
 * in the colour of the predecessor's bar. A dependency that ends on or after its dependent's start is a
 * scheduling conflict and is drawn in red, as are the links of the critical path.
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
  const ws = useWorkspace();
  if (layout.length === 0) return null;
  return (
    <svg className="pointer-events-none absolute inset-0 z-[2]" width={width} height={height} aria-hidden>
      {layout.map(({ from, to }) => {
        const d = arrowPath(from, to, dayWidth, ROW);
        // Red for a scheduling conflict, and along the critical path.
        const color = `var(--sub-${ws.lookup.subteam(from.task.subteamId)?.color ?? "slate"})`;
        const late = (from.critical && to.critical) || Boolean(from.task.dueDate && to.task.startDate && from.task.dueDate >= to.task.startDate);
        return (
          <path
            key={`${from.task.id}-${to.task.id}`}
            d={d}
            fill="none"
            stroke={late ? "var(--danger)" : color}
            strokeWidth="1"
          />
        );
      })}
    </svg>
  );
}
