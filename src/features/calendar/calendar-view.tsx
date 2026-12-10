"use client";

import { ChevronLeft, ChevronRight, Clock, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import { setTaskStatusAction } from "@/app/actions";
import { useCan, useWorkspace } from "@/components/shell/workspace";
import { Button, buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { StatusIcon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { useTaskDialog } from "@/features/tasks/task-dialog";
import { formatTime } from "@/lib/agenda";
import { calendarItems, type CalendarItem } from "@/lib/calendar";
import { addDays, addMonths, formatDate, startOfWeek, toUTCDate } from "@/lib/dates";
import { AGENDA_CATEGORY_COLORS, type AgendaDay, type AgendaItem, type Resource, type TeamEvent } from "@/lib/domain";
import { AgendaStatus, DayView, newEntryDraft, type EntryDialogState } from "./day-view";
import { EventDialog } from "./event-dialog";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function CalendarView({
  view,
  anchor,
  days,
  events,
  agenda,
  resources,
  openEventId,
  openEntryId,
}: {
  view: "month" | "week" | "day";
  anchor: string;
  days: string[];
  events: TeamEvent[];
  /** Agenda days and entries in range; drafts only for executives and up. */
  agenda: { days: AgendaDay[]; items: AgendaItem[] };
  resources: Resource[];
  openEventId: string | null;
  openEntryId: string | null;
}) {
  const ws = useWorkspace();
  const canEdit = useCan("event:write");
  const canAgenda = useCan("agenda:write");
  const [entryDialog, setEntryDialog] = useState<EntryDialogState>(null);
  const day = agenda.days.find((d) => d.date === anchor) ?? null;
  const canCreateTask = useCan("task:create");
  const { newTask } = useTaskDialog();
  const [menu, setMenu] = useState<string | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (!(e.target as HTMLElement).closest(`[data-date="${menu}"]`) || (e instanceof KeyboardEvent && e.key === "Escape")) setMenu(null);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, [menu]);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [dialog, setDialog] = useState<{ event: TeamEvent | null; date: string; endDate?: string } | null>(null);
  // Dragging across days picks a range; letting go offers an event or a task over it.
  const [range, setRange] = useState<{ from: string; to: string; done: boolean } | null>(null);
  const [lo, hi] = range ? [range.from, range.to].sort() : ["", ""];
  useEffect(() => {
    if (!range?.done) return;
    const close = (e: Event) => {
      if (!(e.target as HTMLElement).closest?.("[data-range-menu]") || (e instanceof KeyboardEvent && e.key === "Escape")) setRange(null);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, [range?.done]);
  function startRange(e: ReactPointerEvent, date: string) {
    if (e.button !== 0 || (!canEdit && !canCreateTask) || (e.target as HTMLElement).closest("a,button,[role=menu]")) return;
    setMenu(null);
    setRange({ from: date, to: date, done: false });
    const move = (ev: PointerEvent) => {
      const to = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-date]")?.dataset.date;
      if (to) setRange((r) => (r && !r.done ? { ...r, to } : r));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener(
      "pointerup",
      () => {
        window.removeEventListener("pointermove", move);
        setRange((r) => (r && r.from !== r.to ? { ...r, done: true } : null));
      },
      { once: true },
    );
  }
  const items = useMemo(() => calendarItems(ws.tasks, events, days), [ws.tasks, events, days]);
  const agendaByDay = useMemo(() => {
    const map = new Map<string, AgendaItem[]>();
    for (const i of agenda.items) map.set(i.date, [...(map.get(i.date) ?? []), i]);
    return map;
  }, [agenda.items]);
  const drafts = useMemo(() => new Set(agenda.days.filter((d) => d.status === "draft").map((d) => d.date)), [agenda.days]);

  // A ?event= link (from Overview) opens that event until the dialog is closed.
  const linked = openEventId ? events.find((x) => x.id === openEventId) : undefined;
  const shown: { event: TeamEvent | null; date: string; endDate?: string } | null = dialog ?? (linked ? { event: linked, date: linked.startDate } : null);

  const href = (date: string, v = view) => `/calendar?view=${v}&date=${date}`;
  const step = { month: 0, week: 7, day: 1 }[view];
  const prev = view === "month" ? addMonths(anchor, -1) : addDays(anchor, -step);
  const next = view === "month" ? addMonths(anchor, 1) : addDays(anchor, step);
  const month = anchor.slice(0, 7);
  const title = view === "month" ? formatDate(anchor, "month") : view === "week" ? weekTitle(startOfWeek(anchor)) : formatDate(anchor, "long");

  function closeDialog() {
    setDialog(null);
    if (params.get("event")) router.replace(`${pathname}?view=${view}&date=${anchor}`, { scroll: false });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* The same toolbar in every view, so nothing moves when switching, and it stays under the page header while
          the page scrolls. On a phone the title wraps to its own line. 2.75rem tall from md up; the Day view's robot
          headers stick right below it (top 5.75rem). */}
      <div
        data-calendar-toolbar
        className="sticky top-12 z-20 flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line bg-canvas px-3 py-2 md:h-11 md:flex-nowrap md:px-5"
      >
        <div className="flex items-center">
          <Link href={href(prev)} className={buttonClass("ghost", "icon")} aria-label="Previous">
            <ChevronLeft />
          </Link>
          <Link href={href(ws.today)} className={buttonClass("ghost", "sm")}>
            Today
          </Link>
          <Link href={href(next)} className={buttonClass("ghost", "icon")} aria-label="Next">
            <ChevronRight />
          </Link>
        </div>
        <div className="order-last flex min-w-0 basis-full items-center gap-2 md:order-none md:basis-auto md:flex-1">
          <h2 className="truncate text-sm font-semibold" aria-live="polite">
            {title}
          </h2>
          {view === "day" && <AgendaStatus date={anchor} day={day} count={agendaByDay.get(anchor)?.length ?? 0} />}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <div role="group" aria-label="View" className="flex rounded-md border border-line-strong p-0.5">
            {(["day", "week", "month"] as const).map((v) => (
              <Link
                key={v}
                href={href(anchor, v)}
                aria-current={view === v ? "page" : undefined}
                className={cn("flex h-6 items-center rounded px-2 text-xs capitalize", view === v ? "bg-active font-medium text-fg" : "text-fg-2 hover:text-fg")}
              >
                {v}
              </Link>
            ))}
          </div>
          {view === "day"
            ? canAgenda && <PrimaryButton label="Add entry" onClick={() => setEntryDialog({ entry: null, draft: newEntryDraft(anchor, ws.today) })} />
            : canEdit && <PrimaryButton label="New event" onClick={() => setDialog({ event: null, date: anchor })} />}
        </div>
      </div>

      {view === "day" ? (
        <DayView
          key={anchor}
          date={anchor}
          items={agendaByDay.get(anchor) ?? []}
          resources={resources}
          openEntryId={openEntryId}
          dialog={entryDialog}
          setDialog={setEntryDialog}
          allDay={<AllDay items={items.get(anchor) ?? []} onEvent={(e) => setDialog({ event: e, date: anchor })} />}
        />
      ) : (
        <>
          <Agenda
            days={view === "month" ? days.filter((d) => d.slice(0, 7) === month) : days}
            items={items}
            agenda={agendaByDay}
            drafts={drafts}
            onEvent={(e, d) => setDialog({ event: e, date: d })}
          />
          {grid()}
        </>
      )}

      {shown && <EventDialog event={shown.event} defaultDate={shown.date} defaultEndDate={shown.endDate} onClose={closeDialog} />}
    </div>
  );

  function grid() {
    return (
      <>
        <div className="hidden grid-cols-7 border-b border-line text-2xs md:grid font-medium tracking-wide text-fg-3 uppercase">
          {days.slice(0, 7).map((d, i) => (
            <div key={d} className="px-2 py-1.5">
              {WEEKDAYS[i]}
              {view === "week" && (
                <Link href={href(d, "day")} className={cn("ml-1 rounded px-1 normal-case hover:bg-hover hover:text-fg", d === ws.today && "font-semibold text-accent-text")}>
                  {toUTCDate(d).getUTCDate()}
                </Link>
              )}
            </div>
          ))}
        </div>

        <div className={cn("hidden flex-1 grid-cols-7 md:grid", range && !range.done && "cursor-grabbing select-none", view === "month" ? "auto-rows-[minmax(96px,1fr)]" : "auto-rows-[minmax(360px,1fr)]")}>
          {days.map((d) => {
            const list = items.get(d) ?? [];
            const outside = view === "month" && d.slice(0, 7) !== month;
            const max = view === "month" ? 4 : 50;
            const dayPhases = ws.phases.filter((p) => p.startDate <= d && d <= p.endDate);
            const firstColumn = d === days[days.indexOf(d) - (days.indexOf(d) % 7)];
            return (
              <div
                key={d}
                data-date={d}
                onPointerDown={(e) => startRange(e, d)}
                className={cn(
                  "group relative min-w-0 border-r border-b border-line p-1 [&:nth-child(7n)]:border-r-0",
                  outside && "bg-sidebar/60",
                  range && d >= lo && d <= hi && "bg-accent-soft",
                )}
                style={dayPhases.length > 0 ? { background: `color-mix(in srgb, var(--sub-${dayPhases[0].color}) 7%, transparent)` } : undefined}
              >
                {dayPhases.length > 0 && (
                  <div className="absolute inset-x-0 top-0 flex h-0.5">
                    {dayPhases.map((p) => (
                      <div key={p.id} className="flex-1" style={{ background: `var(--sub-${p.color})` }} />
                    ))}
                  </div>
                )}
                <div className="flex items-center justify-between px-1">
                  {view === "month" && (
                    <Link
                      href={href(d, "day")}
                      aria-label={`${formatDate(d, "long")}, open the day`}
                      className={cn(
                        "tabular grid h-5 min-w-5 place-items-center rounded-full px-1 text-xs",
                        d === ws.today ? "bg-accent font-semibold text-accent-fg" : outside ? "text-fg-3 hover:bg-hover" : "text-fg-2 hover:bg-hover hover:text-fg",
                      )}
                    >
                      {toUTCDate(d).getUTCDate()}
                    </Link>
                  )}
                  {dayPhases
                    .filter((p) => p.startDate === d || firstColumn)
                    .map((p) => (
                      <div key={p.id} className="group/phase relative ml-1 min-w-0 flex-1 hover:z-10">
                        <span className="block truncate rounded-sm px-1 text-2xs leading-4 font-medium" style={{ background: `color-mix(in srgb, var(--sub-${p.color}) 30%, transparent)`, color: "var(--fg)" }}>
                          {p.name}
                        </span>
                        <div role="tooltip" className="pointer-events-none absolute top-full left-0 mt-1 hidden w-max max-w-64 rounded-md border border-line-strong bg-surface px-2.5 py-1.5 text-xs shadow-lg group-hover/phase:block">
                          <div className="font-medium text-fg">{p.name}</div>
                          <div className="tabular text-fg-2">
                            {formatDate(p.startDate)} to {formatDate(p.endDate)}, {p.endDate.slice(0, 4)}
                          </div>
                        </div>
                      </div>
                    ))}
                  {(canEdit || canCreateTask) && (
                    <button
                      type="button"
                      onClick={() => setMenu(menu === d ? null : d)}
                      aria-expanded={menu === d}
                      className={cn(
                        "ml-auto size-5 place-items-center rounded text-fg-3 group-hover:grid hover:bg-hover hover:text-fg",
                        menu === d ? "grid bg-hover" : "hidden",
                      )}
                      aria-label={`Add on ${formatDate(d, "long")}`}
                    >
                      <Plus className="size-3.5" />
                    </button>
                  )}
                </div>
                {range?.done && d === hi && (
                  <div role="menu" data-range-menu className="absolute top-7 right-1 z-20 flex w-44 flex-col rounded-lg border border-line bg-surface p-1 shadow-pop">
                    <p className="px-2 py-1 text-xs text-fg-3">
                      {formatDate(lo)} to {formatDate(hi)}
                    </p>
                    {canEdit && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setRange(null);
                          setDialog({ event: null, date: lo, endDate: hi });
                        }}
                        className="flex h-8 items-center rounded-md px-2 text-left text-sm hover:bg-hover"
                      >
                        Event over these days
                      </button>
                    )}
                    {canCreateTask && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setRange(null);
                          newTask({ startDate: lo, dueDate: hi });
                        }}
                        className="flex h-8 items-center rounded-md px-2 text-left text-sm hover:bg-hover"
                      >
                        Task over these days
                      </button>
                    )}
                  </div>
                )}
                {menu === d && (
                  <div role="menu" className="absolute top-7 right-1 z-20 flex w-36 flex-col rounded-lg border border-line bg-surface p-1 shadow-pop">
                    {canEdit && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenu(null);
                          setDialog({ event: null, date: d });
                        }}
                        className="flex h-8 items-center rounded-md px-2 text-left text-sm hover:bg-hover"
                      >
                        Event
                      </button>
                    )}
                    {canCreateTask && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenu(null);
                          newTask({ dueDate: d });
                        }}
                        className="flex h-8 items-center rounded-md px-2 text-left text-sm hover:bg-hover"
                      >
                        Task due this day
                      </button>
                    )}
                  </div>
                )}
                <AgendaInCell date={d} items={agendaByDay.get(d) ?? []} draft={drafts.has(d)} compact={view === "month"} />
                <ul className="mt-0.5 flex flex-col gap-px">
                  {list.slice(0, max).map((item) => (
                    <li key={item.kind === "task" ? item.task.id : `${item.event.id}-${d}`}>
                      <Entry item={item} onEvent={(e) => setDialog({ event: e, date: d })} />
                    </li>
                  ))}
                  {list.length > max && (
                    <li>
                      <Link href={href(d, "week")} className="block px-1.5 text-2xs text-fg-3 hover:text-fg">
                        {list.length - max} more
                      </Link>
                    </li>
                  )}
                </ul>
              </div>
            );
          })}
        </div>
      </>
    );
  }
}

/** "Dec 6 to 12, 2026", or "Dec 27, 2026 to Jan 2, 2027" across a year. Years everywhere, like Month and Day. */
function weekTitle(start: string): string {
  const end = addDays(start, 6);
  const [y1, y2] = [start.slice(0, 4), end.slice(0, 4)];
  if (y1 !== y2) return `${formatDate(start)}, ${y1} to ${formatDate(end)}, ${y2}`;
  return start.slice(0, 7) === end.slice(0, 7) ? `${formatDate(start)} to ${end.slice(8).replace(/^0/, "")}, ${y1}` : `${formatDate(start)} to ${formatDate(end)}, ${y1}`;
}

/** Same size in every view: icon only on a phone, a fixed width from small screens up. */
function PrimaryButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button size="sm" variant="primary" className="justify-center sm:w-28" onClick={onClick} aria-label={label}>
      <Plus />
      <span className="hidden sm:inline">{label}</span>
    </Button>
  );
}

/** A day's agenda inside a month or week cell: a count in a month, the entries in a week. Opens the Day view. */
function AgendaInCell({ date, items, draft, compact }: { date: string; items: AgendaItem[]; draft: boolean; compact: boolean }) {
  if (items.length === 0) return null;
  const day = `/calendar?view=day&date=${date}`;
  if (compact)
    return (
      <Link href={day} className="mt-0.5 flex h-5 items-center gap-1 truncate rounded px-1.5 text-xs text-fg-2 hover:bg-hover hover:text-fg">
        <Clock className="size-3 shrink-0" />
        <span className="truncate">
          {items.length} on agenda{draft && <span className="text-warning">, draft</span>}
        </span>
      </Link>
    );
  return (
    <ul className="mt-0.5 flex flex-col gap-px" aria-label={draft ? "Agenda, draft" : "Agenda"}>
      {items.map((i) => (
        <li key={i.id}>
          <AgendaLink item={i} draft={draft} />
        </li>
      ))}
    </ul>
  );
}

function AgendaLink({ item, draft }: { item: AgendaItem; draft: boolean }) {
  return (
    <Link
      href={`/calendar?view=day&date=${item.date}&entry=${item.id}`}
      title={draft ? `${item.title} (draft)` : item.title}
      className={cn("flex w-full items-center gap-1.5 truncate rounded px-1.5 py-0.5 text-xs hover:bg-hover", draft && "opacity-70")}
    >
      <span aria-hidden className="h-3 w-0.5 shrink-0 rounded-full" style={{ background: `var(--sub-${AGENDA_CATEGORY_COLORS[item.category]})` }} />
      <span className="tabular shrink-0 text-fg-3">{formatTime(item.startTime)}</span>
      <span className="truncate">{item.title}</span>
    </Link>
  );
}

/** Ordinary events and tasks due on the day shown in the Day view, above its timeline. */
function AllDay({ items, onEvent }: { items: CalendarItem[]; onEvent: (e: TeamEvent) => void }) {
  if (items.length === 0) return null;
  return (
    <div className="flex items-start gap-2 border-b border-line px-3 py-1.5 md:px-5">
      <span className="w-10 shrink-0 pt-0.5 text-2xs font-medium tracking-wide text-fg-3 uppercase">All day</span>
      <ul className="flex min-w-0 flex-1 flex-wrap gap-1">
        {items.map((item) => (
          <li key={item.kind === "task" ? item.task.id : item.event.id} className="max-w-64 min-w-32">
            <Entry item={item} onEvent={onEvent} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Phone layout: a list of days that have something on them, instead of a cramped grid. */
function Agenda({
  days,
  items,
  agenda,
  drafts,
  onEvent,
}: {
  days: string[];
  items: Map<string, CalendarItem[]>;
  agenda: Map<string, AgendaItem[]>;
  drafts: Set<string>;
  onEvent: (e: TeamEvent, d: string) => void;
}) {
  const ws = useWorkspace();
  const busy = days.filter((d) => (items.get(d) ?? []).length > 0 || agenda.has(d));
  return (
    <div className="md:hidden">
      {busy.length === 0 && <p className="px-3 py-8 text-sm text-fg-3">Nothing scheduled in this period.</p>}
      {busy.map((d) => (
        <section key={d} className="border-b border-line px-3 py-2" aria-label={formatDate(d, "long")}>
          <h3 className={cn("mb-1 text-xs font-medium", d === ws.today ? "text-accent-text" : "text-fg-2")}>
            <Link href={`/calendar?view=day&date=${d}`} className="hover:underline">
              {d === ws.today ? "Today, " : ""}
              {formatDate(d, "weekday")}
            </Link>
          </h3>
          <ul className="flex flex-col gap-px">
            {(agenda.get(d) ?? []).map((i) => (
              <li key={i.id}>
                <AgendaLink item={i} draft={drafts.has(d)} />
              </li>
            ))}
            {(items.get(d) ?? []).map((item) => (
              <li key={item.kind === "task" ? item.task.id : `${item.event.id}-${d}`}>
                <Entry item={item} onEvent={(e) => onEvent(e, d)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Entry({ item, onEvent }: { item: CalendarItem; onEvent: (e: TeamEvent) => void }) {
  const ws = useWorkspace();
  const { openTask } = useTaskDialog();
  const canCheck = useCan("task:write");
  const toast = useToast();
  if (item.kind === "event") {
    const e = item.event;
    const color = e.subteamId ? `var(--sub-${ws.lookup.subteam(e.subteamId)?.color ?? "slate"})` : "var(--accent)";
    return (
      <button
        type="button"
        onClick={() => onEvent(e)}
        className={cn(
          "flex h-5 w-full items-center gap-1 truncate rounded px-1.5 text-left text-xs",
          e.type === "competition" ? "font-semibold text-white" : "text-fg",
        )}
        style={e.type === "competition" ? { background: color } : { background: `color-mix(in srgb, ${color} 14%, transparent)` }}
        title={e.title}
      >
        {item.first || e.type !== "competition" ? (
          <span className="truncate">
            {e.startTime && item.first && <span className="tabular mr-1 opacity-75">{e.startTime}</span>}
            {e.title}
          </span>
        ) : (
          <span className="sr-only">{e.title} continues</span>
        )}
      </button>
    );
  }
  const t = item.task;
  const color = `var(--sub-${ws.lookup.subteam(t.subteamId)?.color ?? "slate"})`;
  const overdue = t.status !== "completed" && t.dueDate! < ws.today;
  const done = t.status === "completed";
  return (
    <div className="flex w-full items-center rounded text-xs hover:bg-hover" title={`${t.title} (due)`}>
      {canCheck ? (
        <button
          type="button"
          role="checkbox"
          aria-checked={done}
          aria-label={done ? `Mark ${t.title} not done` : `Mark ${t.title} done`}
          onClick={() => void setTaskStatusAction(t.id, done ? "not_started" : "completed").then((r) => !r.ok && toast(r.error, "error"))}
          className="grid size-5 shrink-0 place-items-center rounded hover:bg-active"
        >
          <StatusIcon status={t.status} className="size-3" />
        </button>
      ) : (
        <span className="grid size-5 shrink-0 place-items-center">
          <StatusIcon status={t.status} className="size-3" />
        </span>
      )}
      <button type="button" onClick={() => openTask(t.id)} className="flex min-w-0 flex-1 items-center gap-1.5 truncate py-0.5 pr-1.5 text-left">
        <span aria-hidden className="h-3 w-0.5 shrink-0 rounded-full" style={{ background: color }} />
        <span className={cn("truncate", done && "text-fg-3 line-through", overdue && "text-danger")}>{t.title}</span>
      </button>
    </div>
  );
}
