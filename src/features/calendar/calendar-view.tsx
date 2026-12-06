"use client";

import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useCan, useWorkspace } from "@/components/shell/workspace";
import { Button, buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { StatusIcon } from "@/components/ui/icons";
import { useTaskDialog } from "@/features/tasks/task-dialog";
import { calendarItems, type CalendarItem } from "@/lib/calendar";
import { addDays, addMonths, formatDate, startOfWeek, toUTCDate } from "@/lib/dates";
import type { TeamEvent } from "@/lib/domain";
import { EventDialog } from "./event-dialog";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function CalendarView({
  view,
  anchor,
  days,
  events,
  openEventId,
}: {
  view: "month" | "week";
  anchor: string;
  days: string[];
  events: TeamEvent[];
  openEventId: string | null;
}) {
  const ws = useWorkspace();
  const canEdit = useCan("event:write");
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
  const [dialog, setDialog] = useState<{ event: TeamEvent | null; date: string } | null>(null);
  const items = useMemo(() => calendarItems(ws.tasks, events, days), [ws.tasks, events, days]);

  // A ?event= link (from Overview) opens that event until the dialog is closed.
  const linked = openEventId ? events.find((x) => x.id === openEventId) : undefined;
  const shown = dialog ?? (linked ? { event: linked, date: linked.startDate } : null);

  const href = (date: string, v = view) => `/calendar?view=${v}&date=${date}`;
  const prev = view === "month" ? addMonths(anchor, -1) : addDays(anchor, -7);
  const next = view === "month" ? addMonths(anchor, 1) : addDays(anchor, 7);
  const month = anchor.slice(0, 7);
  const title = view === "month" ? formatDate(anchor, "month") : `Week of ${formatDate(startOfWeek(anchor))}`;

  function closeDialog() {
    setDialog(null);
    if (params.get("event")) router.replace(`${pathname}?view=${view}&date=${anchor}`, { scroll: false });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 md:px-5">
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
        <h2 className="text-sm font-semibold" aria-live="polite">
          {title}
        </h2>
        <div className="ml-auto flex items-center gap-2">
          <div role="group" aria-label="View" className="flex rounded-md border border-line-strong p-0.5">
            {(["month", "week"] as const).map((v) => (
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
          {canEdit && (
            <Button size="sm" variant="primary" onClick={() => setDialog({ event: null, date: anchor })}>
              <Plus />
              <span className="hidden sm:inline">New event</span>
            </Button>
          )}
        </div>
      </div>

      <Agenda days={view === "month" ? days.filter((d) => d.slice(0, 7) === month) : days} items={items} onEvent={(e, d) => setDialog({ event: e, date: d })} />

      <div className="hidden grid-cols-7 border-b border-line text-2xs md:grid font-medium tracking-wide text-fg-3 uppercase">
        {days.slice(0, 7).map((d, i) => (
          <div key={d} className="px-2 py-1.5">
            {WEEKDAYS[i]}
            {view === "week" && <span className="ml-1 normal-case">{toUTCDate(d).getUTCDate()}</span>}
          </div>
        ))}
      </div>

      <div className={cn("hidden flex-1 grid-cols-7 md:grid", view === "month" ? "auto-rows-[minmax(96px,1fr)]" : "auto-rows-[minmax(360px,1fr)]")}>
        {days.map((d) => {
          const list = items.get(d) ?? [];
          const outside = view === "month" && d.slice(0, 7) !== month;
          const max = view === "month" ? 4 : 50;
          return (
            <div
              key={d}
              data-date={d}
              className={cn("group relative min-w-0 border-r border-b border-line p-1 [&:nth-child(7n)]:border-r-0", outside && "bg-sidebar/60")}
            >
              <div className="flex items-center justify-between px-1">
                {view === "month" && (
                  <span
                    className={cn(
                      "tabular grid h-5 min-w-5 place-items-center rounded-full px-1 text-xs",
                      d === ws.today ? "bg-accent font-semibold text-accent-fg" : outside ? "text-fg-3" : "text-fg-2",
                    )}
                  >
                    {toUTCDate(d).getUTCDate()}
                  </span>
                )}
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

      {shown && <EventDialog event={shown.event} defaultDate={shown.date} onClose={closeDialog} />}
    </div>
  );
}

/** Phone layout: a list of days that have something on them, instead of a cramped grid. */
function Agenda({ days, items, onEvent }: { days: string[]; items: Map<string, CalendarItem[]>; onEvent: (e: TeamEvent, d: string) => void }) {
  const ws = useWorkspace();
  const busy = days.filter((d) => (items.get(d) ?? []).length > 0);
  return (
    <div className="md:hidden">
      {busy.length === 0 && <p className="px-3 py-8 text-sm text-fg-3">Nothing scheduled in this period.</p>}
      {busy.map((d) => (
        <section key={d} className="border-b border-line px-3 py-2" aria-label={formatDate(d, "long")}>
          <h3 className={cn("mb-1 text-xs font-medium", d === ws.today ? "text-accent-text" : "text-fg-2")}>
            {d === ws.today ? "Today, " : ""}
            {formatDate(d, "weekday")}
          </h3>
          <ul className="flex flex-col gap-px">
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
  return (
    <button
      type="button"
      onClick={() => openTask(t.id)}
      className="flex w-full items-center gap-1.5 truncate rounded px-1.5 py-0.5 text-left text-xs hover:bg-hover"
      title={`${t.title} (due)`}
    >
      <span aria-hidden className="h-3 w-0.5 shrink-0 rounded-full" style={{ background: color }} />
      <StatusIcon status={t.status} className="size-3" />
      <span className={cn("truncate", t.status === "completed" && "text-fg-3 line-through", overdue && "text-danger")}>{t.title}</span>
    </button>
  );
}
