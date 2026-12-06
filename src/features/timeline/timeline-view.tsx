"use client";

import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { useWorkspace } from "@/components/shell/workspace";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Select } from "@/components/ui/field";
import { StatusIcon } from "@/components/ui/icons";
import { EmptyState } from "@/components/ui/misc";
import { useTaskDialog } from "@/features/tasks/task-dialog";
import { addDays, dayOfWeek, diffDays, formatDate, startOfWeek, toUTCDate } from "@/lib/dates";
import { buildGantt, type GanttBar } from "@/lib/gantt";

const ZOOMS = {
  weeks: { label: "Weeks", dayWidth: 36, days: 42, step: 7 },
  months: { label: "Months", dayWidth: 14, days: 120, step: 28 },
  season: { label: "Season", dayWidth: 6, days: 210, step: 56 },
} as const;
type Zoom = keyof typeof ZOOMS;
const ROW = 32;
const HEADER = 44;

export function TimelineView({ initialProject }: { initialProject: string | null }) {
  const ws = useWorkspace();
  const { openTask } = useTaskDialog();
  const [zoom, setZoom] = useState<Zoom>("weeks");
  const [from, setFrom] = useState(() => addDays(startOfWeek(ws.today), -7));
  const [subteam, setSubteam] = useState("all");
  const [project, setProject] = useState(initialProject ?? "all");
  const [hideDone, setHideDone] = useState(false);
  const z = ZOOMS[zoom];

  const tasks = ws.tasks.filter(
    (t) =>
      (subteam === "all" || t.subteamId === subteam) &&
      (project === "all" || t.projectId === project) &&
      (!hideDone || t.status !== "completed"),
  );
  const layout = useMemo(() => buildGantt(tasks, ws.projects, from, z.days, ws.today), [tasks, ws.projects, from, z.days, ws.today]);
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
          <Select aria-label="Subteam" value={subteam} onChange={(e) => setSubteam(e.target.value)} className="h-7 w-auto text-sm">
            <option value="all">All subteams</option>
            {ws.subteams.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <Select aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)} className="h-7 w-auto text-sm">
            <option value="all">All projects</option>
            {ws.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <label className="flex h-7 items-center gap-1.5 text-sm text-fg-2">
            <input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} className="accent-[var(--accent)]" />
            Hide completed
          </label>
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
        <div className="scroll-quiet relative min-h-0 flex-1 overflow-auto" data-testid="gantt">
          <div className="relative flex" style={{ width: width + 1, minWidth: "100%" }}>
            {/* Left: task names, sticky while scrolling sideways */}
            <div className="sticky left-0 z-10 w-36 shrink-0 border-r border-line bg-canvas sm:w-60">
              <div style={{ height: HEADER }} className="border-b border-line" />
              {layout.groups.map((g) => (
                <div key={g.id}>
                  <div style={{ height: ROW }} className="flex items-center border-b border-line bg-sidebar px-3 text-xs font-semibold text-fg-2">
                    <span className="truncate">{g.name}</span>
                  </div>
                  {g.bars.map((b) => (
                    <button
                      key={b.task.id}
                      type="button"
                      onClick={() => openTask(b.task.id)}
                      style={{ height: ROW }}
                      className="flex w-full items-center gap-2 border-b border-line px-3 text-left text-sm hover:bg-hover"
                    >
                      <StatusIcon status={b.task.status} />
                      <span className={cn("truncate", b.task.status === "completed" && "text-fg-3")}>{b.task.title}</span>
                    </button>
                  ))}
                </div>
              ))}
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
            {m.label}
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
  const color = `var(--sub-${ws.lookup.subteam(bar.task.subteamId)?.color ?? "slate"})`;
  const done = bar.task.status === "completed";
  const top = bar.row * ROW + 7;
  const label = `${bar.task.title}, ${bar.task.startDate ? `${formatDate(bar.task.startDate)} to ` : ""}${bar.task.dueDate ? `due ${formatDate(bar.task.dueDate)}` : ""}${bar.overdue ? ", overdue" : ""}${done ? ", completed" : ""}`;

  if (bar.milestone) {
    const size = 14;
    return (
      <button
        type="button"
        onClick={onOpen}
        aria-label={label}
        title={label}
        className="absolute z-[3] rotate-45 rounded-[2px] border-2 transition-transform hover:scale-110"
        style={{
          left: bar.start * dayWidth + dayWidth / 2 - size / 2,
          top: top + 2,
          width: size,
          height: size,
          borderColor: bar.overdue ? "var(--danger)" : color,
          background: done ? color : bar.overdue ? "var(--danger-soft)" : "var(--surface)",
        }}
      />
    );
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={label}
      title={label}
      className={cn(
        "absolute z-[3] flex items-center gap-1 overflow-hidden px-1.5 text-left text-2xs font-medium text-white transition-[filter] hover:brightness-110",
        bar.clippedStart ? "rounded-l-none" : "rounded-l-[5px]",
        bar.clippedEnd ? "rounded-r-none" : "rounded-r-[5px]",
        done && "opacity-55",
        bar.overdue && "ring-2 ring-danger ring-offset-1 ring-offset-canvas",
      )}
      style={{ left: bar.start * dayWidth + 1, width: (bar.end - bar.start + 1) * dayWidth - 2, top, height: ROW - 14, background: color }}
    >
      {done && <Check className="size-3 shrink-0" />}
      {dayWidth * (bar.end - bar.start + 1) > 80 && <span className="truncate">{bar.task.title}</span>}
    </button>
  );
}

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
    <svg className="pointer-events-none absolute inset-0 z-[2] text-fg-3" width={width} height={height} aria-hidden>
      <defs>
        <marker id="dep-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0 0 8 4 0 8z" fill="currentColor" />
        </marker>
      </defs>
      {layout.map(({ from, to }) => {
        const x1 = (from.end + 1) * dayWidth;
        const y1 = from.row * ROW + ROW / 2;
        const x2 = to.start * dayWidth;
        const y2 = to.row * ROW + ROW / 2;
        const mid = Math.max(x1 + 6, Math.min(x2 - 6, x1 + 12));
        // A dependency that ends after its dependent starts is a scheduling conflict; draw it in red.
        const late = from.task.dueDate && to.task.startDate && from.task.dueDate >= to.task.startDate;
        return (
          <path
            key={`${from.task.id}-${to.task.id}`}
            d={`M${x1} ${y1} H${mid} V${y2} H${x2}`}
            fill="none"
            stroke={late ? "var(--danger)" : "currentColor"}
            strokeWidth="1.25"
            markerEnd="url(#dep-arrow)"
          />
        );
      })}
    </svg>
  );
}
