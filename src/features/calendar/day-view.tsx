"use client";

import { Bot, Settings2 } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { setAgendaStatusAction, updateAgendaItemAction } from "@/app/actions";
import { useCan, useWorkspace } from "@/components/shell/workspace";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { useToast } from "@/components/ui/toast";
import {
  allConflicts,
  DAY_MINUTES,
  findConflicts,
  formatRange,
  formatTime,
  fromMinutes,
  layoutDay,
  minutesNow,
  resourceDay,
  snap,
  toMinutes,
} from "@/lib/agenda";
import { AGENDA_CATEGORY_COLORS, AGENDA_CATEGORY_LABELS, type AgendaDay, type AgendaItem, type Resource } from "@/lib/domain";
import { AgendaEntryDialog, type EntryDraft } from "./agenda-entry-dialog";
import { RobotsDialog } from "./robots-dialog";

const HOUR = 56;
const PX = HOUR / 60;
const STEP = 15;
const LAST = DAY_MINUTES - 1;

type Times = { startTime: string; endTime: string };
type Drag = { kind: "create" | "move" | "resize"; id?: string; moved: boolean } & Times;

/**
 * One day of the calendar as a timeline: the agenda in the middle, and a lane per robot beside it showing
 * when each is booked. Executives and up drag on empty time to add an entry, drag an entry to move it, drag
 * its bottom edge to change its length, and press Alt+Up or Alt+Down to nudge it by 15 minutes.
 */
export type EntryDialogState = { entry: AgendaItem | null; draft: EntryDraft } | null;

/** A new entry's default hour: the next whole hour today, or 3 PM, after school, on other days. */
export function newEntryDraft(date: string, today: string): EntryDraft {
  const start = Math.min(date === today ? Math.ceil(minutesNow() / 60) * 60 : 15 * 60, 22 * 60);
  return { date, startTime: fromMinutes(start), endTime: fromMinutes(start + 60) };
}

export function DayView({
  date,
  items,
  resources,
  allDay,
  openEntryId,
  dialog,
  setDialog,
}: {
  date: string;
  items: AgendaItem[];
  resources: Resource[];
  /** Ordinary calendar events and tasks due today, drawn above the timeline. */
  allDay: ReactNode;
  openEntryId: string | null;
  /** Kept by the calendar, so its toolbar's Add entry button can open it. */
  dialog: EntryDialogState;
  setDialog: (d: EntryDialogState) => void;
}) {
  const ws = useWorkspace();
  const canEdit = useCan("agenda:write");
  const toast = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const [robotsOpen, setRobotsOpen] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [overrides, setOverrides] = useState<Record<string, Times>>({});
  const column = useRef<HTMLDivElement>(null);
  const now = useNow(date === ws.today);

  // Fresh data from the server replaces any position kept from a drag.
  const [seen, setSeen] = useState(items);
  if (seen !== items) {
    setSeen(items);
    setOverrides({});
  }

  const shown = useMemo(
    () =>
      items.map((i) => {
        const t = drag?.id === i.id ? drag : overrides[i.id];
        return t ? { ...i, startTime: t.startTime, endTime: t.endTime } : i;
      }),
    [items, drag, overrides],
  );
  // The whole day, midnight to midnight; it scrolls, and opens near the first entry.
  const [from, to] = [0, 24];
  const top = (time: string) => (toMinutes(time) - from * 60) * PX;
  const height = (t: Times) => Math.max(12, (toMinutes(t.endTime) - toMinutes(t.startTime)) * PX - 2);
  const clashes = useMemo(() => allConflicts(shown), [shown]);
  const lanes = resources.filter((r) => !r.archived || items.some((i) => i.resourceIds.includes(r.id)));
  const robotName = (id: string) => resources.find((r) => r.id === id)?.name ?? "Robot";

  const linked = openEntryId ? items.find((i) => i.id === openEntryId) : undefined;
  const open = dialog ?? (linked ? { entry: linked, draft: { date, startTime: linked.startTime, endTime: linked.endTime } } : null);

  function closeDialog() {
    setDialog(null);
    if (openEntryId) router.replace(`${pathname}?view=day&date=${date}`, { scroll: false });
  }

  function minutesAt(clientY: number) {
    const rect = column.current!.getBoundingClientRect();
    return (clientY - rect.top) / PX + from * 60;
  }

  async function save(item: AgendaItem, t: Times) {
    if (t.startTime === item.startTime && t.endTime === item.endTime) return;
    setOverrides((o) => ({ ...o, [item.id]: t }));
    const r = await updateAgendaItemAction(item.id, t);
    if (!r.ok) {
      toast(r.error, "error");
      setOverrides(({ [item.id]: _, ...rest }) => rest);
    }
  }

  function begin(e: PointerEvent, kind: Drag["kind"], item?: AgendaItem) {
    if (e.button !== 0 || !canEdit) return;
    e.preventDefault();
    e.stopPropagation();
    const y0 = e.clientY;
    const m0 = minutesAt(y0);
    const anchor = Math.floor(m0 / STEP) * STEP;
    const base = item ? { s: toMinutes(item.startTime), e: toMinutes(item.endTime) } : { s: anchor, e: anchor + STEP };
    let state: Drag = { kind, id: item?.id, moved: false, startTime: fromMinutes(base.s), endTime: fromMinutes(base.e) };
    const update = (clientY: number) => {
      const m = minutesAt(clientY);
      const delta = snap(m - m0, STEP);
      let s = base.s;
      let en = base.e;
      if (kind === "move") {
        const len = base.e - base.s;
        s = Math.max(0, Math.min(LAST - len, base.s + delta));
        en = s + len;
      } else if (kind === "resize") en = Math.min(LAST, Math.max(base.s + STEP, base.e + delta));
      else {
        const cur = Math.max(0, Math.min(LAST, snap(m, STEP)));
        [s, en] = cur > anchor ? [anchor, Math.max(anchor + STEP, cur)] : [cur, anchor + STEP];
      }
      const moved = state.moved || Math.abs(clientY - y0) > 4;
      if (moved && !state.moved) window.dispatchEvent(new Event("board-drag-start"));
      state = { ...state, moved, startTime: fromMinutes(s), endTime: fromMinutes(Math.min(LAST, en)) };
      setDrag(state);
    };
    const move = (ev: globalThis.PointerEvent) => update(ev.clientY);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      setDrag(null);
      if (state.moved) window.dispatchEvent(new Event("board-drag-end"));
      if (item && !state.moved) return setDialog({ entry: item, draft: item });
      if (item) return void save(item, state);
      const times = state.moved ? state : { startTime: fromMinutes(anchor), endTime: fromMinutes(Math.min(LAST, anchor + 60)) };
      setDialog({ entry: null, draft: { date, startTime: times.startTime, endTime: times.endTime } });
    };
    const cancel = () => {
      state = { ...state, moved: false };
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      setDrag(null);
      window.dispatchEvent(new Event("board-drag-end"));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    setDrag(state);
  }

  function nudge(e: KeyboardEvent, item: AgendaItem) {
    if (!canEdit || !e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const d = e.key === "ArrowUp" ? -STEP : STEP;
    const s = toMinutes(item.startTime) + d;
    const en = toMinutes(item.endTime) + d;
    if (s >= 0 && en <= LAST) void save(item, { startTime: fromMinutes(s), endTime: fromMinutes(en) });
  }

  // Open an hour before the first entry, or before now on an empty today, or at 8 AM.
  const first = items.length ? Math.min(...items.map((i) => toMinutes(i.startTime))) : date === ws.today ? minutesNow() : 9 * 60;
  useEffect(() => {
    // The page itself scrolls; leave room for what stays on screen: the page header and calendar toolbar, and
    // from md up the robot headers.
    const top = column.current?.getBoundingClientRect().top;
    const toolbar = document.querySelector("[data-calendar-toolbar]")?.getBoundingClientRect().bottom ?? 0;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const sticky = toolbar + (window.matchMedia("(min-width: 768px)").matches ? 2.25 * rem : 0);
    if (top !== undefined) window.scrollTo({ top: Math.max(0, top + window.scrollY - sticky + (first - 60) * PX) });
    // Only when the day opens; later edits should not move the page under someone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hours = Array.from({ length: to - from }, (_, i) => from + i);
  const bodyHeight = (to - from) * HOUR;
  const dragClash = drag?.id ? findConflicts(shown.find((i) => i.id === drag.id)!, shown) : [];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {allDay}

      <div className="overflow-x-clip">
        <div
          // Phones get the gutter and the agenda only; robot lanes become a list below.
          className="grid min-w-full grid-cols-[44px_minmax(0,1fr)] md:[grid-template-columns:var(--day-cols)]"
          style={{ "--day-cols": `52px minmax(240px, 1fr) ${lanes.length ? `repeat(${lanes.length}, minmax(96px, 128px))` : ""} ${canEdit ? "auto" : ""}` } as CSSProperties}
        >
          {/* Lane headers */}
          <div className="z-10 md:sticky md:top-[5.75rem] border-b border-line bg-surface" />
          <div className="z-10 md:sticky md:top-[5.75rem] flex h-9 items-center border-b border-line bg-surface px-2 text-2xs font-medium tracking-wide text-fg-3 uppercase">Agenda</div>
          {lanes.map((r) => (
            <LaneHeader key={r.id} resource={r} items={shown} now={now} />
          ))}
          {canEdit && (
            <div className="z-10 md:sticky md:top-[5.75rem] hidden h-9 items-center border-b border-l border-line bg-surface px-1 md:flex">
              <Button size="sm" variant="ghost" onClick={() => setRobotsOpen(true)} aria-label="Manage robots" title="Manage robots">
                {lanes.length ? <Settings2 /> : <Bot />}
                {!lanes.length && "Add robots"}
              </Button>
            </div>
          )}

          {/* Hour gutter */}
          <div className="relative" style={{ height: bodyHeight }}>
            {hours.map((h) => (
              <span key={h} className={cn("tabular absolute right-2 text-2xs text-fg-3", h > from && "-translate-y-1/2")} style={{ top: (h - from) * HOUR + (h > from ? 0 : 2) }}>
                {formatTime(fromMinutes(h * 60))}
              </span>
            ))}
          </div>

          {/* Agenda column */}
          <div
            ref={column}
            className={cn("relative border-l border-line", canEdit && "cursor-crosshair touch-none")}
            style={{ height: bodyHeight }}
            onPointerDown={(e) => canEdit && e.target === e.currentTarget && begin(e, "create")}
          >
            <HourLines hours={hours.length} />
            {now !== null && now >= from * 60 && now <= to * 60 && <NowLine top={(now - from * 60) * PX} />}
            {items.length === 0 && !drag && (
              <p className="pointer-events-none absolute inset-x-0 top-6 text-center text-sm text-fg-3">
                {canEdit ? "Drag on the timeline to add an entry" : "No agenda has been published for this day."}
              </p>
            )}
            {layoutDay(shown).map(({ item, col, cols }) => {
              const dragging = drag?.id === item.id;
              const bad = clashes.has(item.id) || (dragging && dragClash.length > 0);
              const color = `var(--sub-${AGENDA_CATEGORY_COLORS[item.category]})`;
              const h = height(item);
              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`${item.title}, ${formatRange(item)}`}
                  onPointerDown={(e) => begin(e, "move", item)}
                  onClick={canEdit ? undefined : () => setDialog({ entry: item, draft: item })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setDialog({ entry: item, draft: item });
                    } else nudge(e, item);
                  }}
                  className={cn(
                    "group absolute flex flex-col overflow-hidden rounded-md border-l-[3px] px-2 text-left text-xs outline-none select-none focus-visible:ring-2 focus-visible:ring-accent",
                    h < 24 ? "justify-center text-2xs leading-none" : "py-1",
                    canEdit ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
                    dragging && "z-20 shadow-pop",
                    bad && "ring-2 ring-danger",
                  )}
                  style={{
                    top: top(item.startTime) + 1,
                    height: h,
                    left: `calc(${(col / cols) * 100}% + 4px)`,
                    width: `calc(${100 / cols}% - 8px)`,
                    borderLeftColor: color,
                    background: `color-mix(in srgb, ${color} ${dragging ? 24 : 14}%, var(--surface))`,
                  }}
                >
                  <span className="truncate font-medium text-fg">{item.title}</span>
                  {h > 30 && (
                    <span className="tabular truncate text-fg-2">
                      {formatRange(item)}
                      {item.location && `, ${item.location}`}
                    </span>
                  )}
                  {h > 48 && item.resourceIds.length > 0 && (
                    <span className={cn("flex items-center gap-1 truncate", bad ? "text-danger" : "text-fg-2")}>
                      <Bot className="size-3 shrink-0" />
                      <span className="truncate">{item.resourceIds.map(robotName).join(", ")}</span>
                    </span>
                  )}
                  {dragging && dragClash.length > 0 && (
                    <span className="truncate font-medium text-danger">{robotName(dragClash[0].resourceId)} is booked then</span>
                  )}
                  {canEdit && (
                    <span
                      aria-hidden
                      onPointerDown={(e) => begin(e, "resize", item)}
                      className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize opacity-0 group-hover:opacity-100"
                    >
                      <span className="mx-auto mt-0.5 block h-0.5 w-6 rounded-full bg-fg-3" />
                    </span>
                  )}
                </div>
              );
            })}
            {drag?.kind === "create" && drag.moved && (
              <div
                className="pointer-events-none absolute inset-x-1 rounded-md border border-dashed border-accent bg-accent-soft px-2 py-1 text-xs text-accent-text"
                style={{ top: top(drag.startTime) + 1, height: height(drag) }}
              >
                {formatRange(drag)}
              </div>
            )}
          </div>

          {/* Robot lanes */}
          {lanes.map((r) => (
            <div key={r.id} className="relative hidden border-l border-line bg-sidebar/40 md:block" style={{ height: bodyHeight }}>
              <HourLines hours={hours.length} />
              {now !== null && now >= from * 60 && now <= to * 60 && <NowLine top={(now - from * 60) * PX} />}
              {shown
                .filter((i) => i.resourceIds.includes(r.id))
                .map((i) => {
                  const bad = clashes.has(i.id) && shown.some((o) => o.id !== i.id && o.resourceIds.includes(r.id) && findConflicts(i, [o]).length);
                  const color = `var(--sub-${AGENDA_CATEGORY_COLORS[i.category]})`;
                  return (
                    <button
                      key={i.id}
                      type="button"
                      onClick={() => setDialog({ entry: i, draft: i })}
                      title={`${r.name}: ${i.title}, ${formatRange(i)}`}
                      className={cn("absolute inset-x-1 overflow-hidden rounded px-1.5 text-left text-2xs text-fg", height(i) >= 24 && "py-0.5", bad && "hatch-danger ring-1 ring-danger")}
                      style={{ top: top(i.startTime) + 1, height: height(i), background: bad ? undefined : `color-mix(in srgb, ${color} 30%, var(--surface))` }}
                    >
                      <span className="block truncate font-medium">{i.title}</span>
                    </button>
                  );
                })}
            </div>
          ))}
          {canEdit && <div className="hidden border-l border-line md:block" />}
        </div>

        <PhoneRobots lanes={lanes} items={shown} onOpen={(i) => setDialog({ entry: i, draft: i })} onManage={canEdit ? () => setRobotsOpen(true) : undefined} />
      </div>

      {open && <AgendaEntryDialog entry={open.entry} draft={open.draft} dayItems={items} resources={resources} onClose={closeDialog} />}
      {robotsOpen && <RobotsDialog resources={resources} onClose={() => setRobotsOpen(false)} />}
    </div>
  );
}

/** Executives and up, in the calendar toolbar: whether the day is published, and the button to change it. */
export function AgendaStatus({ date, day, count }: { date: string; day: AgendaDay | null; count: number }) {
  const canEdit = useCan("agenda:write");
  const toast = useToast();
  const [pending, start] = useTransition();
  if (!canEdit || (count === 0 && day?.status !== "published")) return null;
  const published = day?.status === "published";
  const set = (status: "draft" | "published") =>
    start(async () => {
      const r = await setAgendaStatusAction(date, status);
      if (!r.ok) return toast(r.error, "error");
      toast(status === "published" ? "Agenda published" : "Agenda returned to draft");
    });
  return (
    <span className="flex items-center gap-1.5">
      <span className={cn("rounded px-1.5 py-0.5 text-xs font-medium", published ? "bg-accent-soft text-accent-text" : "bg-warning-soft text-warning")}>
        {published ? "Published" : "Draft"}
      </span>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => set(published ? "draft" : "published")}>
        {published ? "Unpublish" : "Publish"}
      </Button>
    </span>
  );
}

function LaneHeader({ resource, items, now }: { resource: Resource; items: AgendaItem[]; now: number | null }) {
  const { busy } = resourceDay(resource.id, items);
  const minutes = busy.reduce((n, i) => n + toMinutes(i.endTime) - toMinutes(i.startTime), 0);
  const current = now === null ? undefined : busy.find((i) => toMinutes(i.startTime) <= now && now < toMinutes(i.endTime));
  const summary = current
    ? `In use until ${formatTime(current.endTime)}`
    : now !== null
      ? busy.length
        ? "Free now"
        : "Free all day"
      : busy.length
        ? `Booked ${minutes % 60 ? (minutes / 60).toFixed(1) : minutes / 60} h`
        : "Free all day";
  return (
    <div className="z-10 md:sticky md:top-[5.75rem] hidden h-9 min-w-0 flex-col justify-center border-b border-l border-line bg-surface px-2 md:flex">
      <span className="flex items-center gap-1 truncate text-xs font-medium">
        <Bot className="size-3.5 shrink-0 text-fg-3" />
        <span className={cn("truncate", resource.archived && "text-fg-3 line-through")}>{resource.name}</span>
      </span>
      <span className={cn("truncate text-2xs", current ? "text-warning" : "text-fg-3")}>{summary}</span>
    </div>
  );
}

/** On a phone the lanes would be too narrow, so each robot's day is a short list under the timeline. */
function PhoneRobots({ lanes, items, onOpen, onManage }: { lanes: Resource[]; items: AgendaItem[]; onOpen: (i: AgendaItem) => void; onManage?: () => void }) {
  if (!lanes.length && !onManage) return null;
  return (
    <section className="border-t border-line px-3 py-3 md:hidden" aria-label="Robot schedule">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-2xs font-medium tracking-wide text-fg-3 uppercase">Robots</h3>
        {onManage && (
          <Button size="sm" variant="ghost" onClick={onManage}>
            {lanes.length ? "Manage robots" : "Add robots"}
          </Button>
        )}
      </div>
      <ul className="flex flex-col gap-2">
        {lanes.map((r) => {
          const { busy } = resourceDay(r.id, items);
          return (
            <li key={r.id} className="text-sm">
              <div className="flex items-center gap-1.5 font-medium">
                <Bot className="size-3.5 text-fg-3" />
                {r.name}
                {!busy.length && <span className="font-normal text-fg-3">, free all day</span>}
              </div>
              {busy.map((i) => (
                <button key={i.id} type="button" onClick={() => onOpen(i)} className="ml-5 block text-left text-xs text-fg-2 hover:text-fg">
                  <span className="tabular">{formatRange(i)}</span>, {i.title}
                  <span className="text-fg-3"> ({AGENDA_CATEGORY_LABELS[i.category]})</span>
                </button>
              ))}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function HourLines({ hours }: { hours: number }) {
  return (
    <>
      {Array.from({ length: hours }, (_, i) => (
        <div key={i} aria-hidden className="pointer-events-none absolute inset-x-0 border-t border-line" style={{ top: i * HOUR }} />
      ))}
    </>
  );
}

function NowLine({ top }: { top: number }) {
  return <div aria-hidden className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-danger" style={{ top }} />;
}

/** Minutes past midnight in the team's time zone, updated each minute; null when the day shown is not today. */
function useNow(isToday: boolean): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!isToday) return;
    const tick = () => setNow(minutesNow());
    // Set after the first paint, so the server render and the browser's first render agree.
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [isToday]);
  return isToday ? now : null;
}
