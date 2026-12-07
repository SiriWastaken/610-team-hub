import { TEAM_TIME_ZONE } from "./dates";
import type { AgendaItem } from "./domain";

// Pure scheduling logic for the calendar's Day View. Times are "HH:MM" strings on one day, and every
// interval is half-open, [start, end): a block ending at 10:00 and one starting at 10:00 do not overlap.

export type Slot = Pick<AgendaItem, "startTime" | "endTime">;
export type Booking = Pick<AgendaItem, "id" | "date" | "startTime" | "endTime" | "resourceIds">;

export const DAY_MINUTES = 24 * 60;

export function toMinutes(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

/** Minutes since midnight to "HH:MM", clamped to the day (23:59 at most, so it stays a valid time). */
export function fromMinutes(minutes: number): string {
  const m = Math.max(0, Math.min(DAY_MINUTES - 1, Math.round(minutes)));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Minutes past midnight right now in the team's time zone. */
export function minutesNow(timeZone: string = TEAM_TIME_ZONE, now: Date = new Date()): number {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now).split(":").map(Number);
  return h * 60 + m;
}

export function snap(minutes: number, step = 15): number {
  return Math.round(minutes / step) * step;
}

export function overlaps(a: Slot, b: Slot): boolean {
  return a.startTime < b.endTime && b.startTime < a.endTime;
}

/** "15:30" -> "3:30 PM"; "15:00" -> "3 PM". */
export function formatTime(time: string): string {
  const h = Number(time.slice(0, 2));
  const m = time.slice(3, 5);
  const hour = h % 12 || 12;
  return `${hour}${m === "00" ? "" : `:${m}`} ${h % 24 < 12 ? "AM" : "PM"}`;
}

export function formatRange(slot: Slot): string {
  const [a, b] = [formatTime(slot.startTime), formatTime(slot.endTime)];
  // "9 to 11 AM" rather than "9 AM to 11 AM" when both halves share AM or PM.
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)} to ${b}` : `${a} to ${b}`;
}

export interface Conflict<T extends Booking = Booking> {
  resourceId: string;
  /** The other entry already holding the resource. */
  with: T;
}

/**
 * Resources `candidate` wants that another entry on the same day already holds at an overlapping time.
 * The server runs this inside a transaction; the Day View runs it to warn before saving.
 */
export function findConflicts<T extends Booking>(candidate: Booking, others: T[]): Conflict<T>[] {
  const out: Conflict<T>[] = [];
  for (const o of others) {
    if (o.id === candidate.id || o.date !== candidate.date || !overlaps(candidate, o)) continue;
    for (const r of candidate.resourceIds) if (o.resourceIds.includes(r)) out.push({ resourceId: r, with: o });
  }
  return out;
}

/** Every pair of entries double-booking a resource on one day. Only older or hand-edited data can have these. */
export function allConflicts(items: Booking[]): Set<string> {
  const ids = new Set<string>();
  items.forEach((a, i) =>
    items.slice(i + 1).forEach((b) => {
      if (a.date === b.date && overlaps(a, b) && a.resourceIds.some((r) => b.resourceIds.includes(r))) {
        ids.add(a.id);
        ids.add(b.id);
      }
    }),
  );
  return ids;
}

export function sortAgenda<T extends Slot & { title: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.startTime.localeCompare(b.startTime) || a.endTime.localeCompare(b.endTime) || a.title.localeCompare(b.title));
}

export interface Placed<T> {
  item: T;
  /** Column within its cluster of overlapping entries, and how many columns that cluster has. */
  col: number;
  cols: number;
}

/** Side-by-side columns for overlapping entries, like Google Calendar: each takes the first free column. */
export function layoutDay<T extends Slot & { title: string }>(items: T[]): Placed<T>[] {
  const out: Placed<T>[] = [];
  let cluster: Placed<T>[] = [];
  let clusterEnd = "";
  const flush = () => {
    const cols = Math.max(0, ...cluster.map((p) => p.col)) + 1;
    for (const p of cluster) p.cols = cols;
    out.push(...cluster);
    cluster = [];
    clusterEnd = "";
  };
  for (const item of sortAgenda(items)) {
    if (cluster.length && item.startTime >= clusterEnd) flush();
    const taken = new Set(cluster.filter((p) => overlaps(p.item, item)).map((p) => p.col));
    let col = 0;
    while (taken.has(col)) col++;
    cluster.push({ item, col, cols: 1 });
    if (item.endTime > clusterEnd) clusterEnd = item.endTime;
  }
  if (cluster.length) flush();
  return out;
}

/** Whole hours to draw: 8 AM to 6 PM, widened to fit every entry. */
export function visibleHours(items: Slot[], from = 8, to = 18): [number, number] {
  let a = from;
  let b = to;
  for (const i of items) {
    a = Math.min(a, Math.floor(toMinutes(i.startTime) / 60));
    b = Math.max(b, Math.ceil(toMinutes(i.endTime) / 60));
  }
  return [a, Math.min(24, b)];
}

/** One resource's day: its bookings in order, and the free gaps between `from` and `to` hours. */
export function resourceDay<T extends Booking & { title: string }>(resourceId: string, items: T[], from = 0, to = 24) {
  const busy = sortAgenda(items.filter((i) => i.resourceIds.includes(resourceId)));
  const free: Slot[] = [];
  let cursor = fromMinutes(from * 60);
  const end = to >= 24 ? "24:00" : fromMinutes(to * 60);
  for (const b of busy) {
    if (b.startTime > cursor) free.push({ startTime: cursor, endTime: b.startTime < end ? b.startTime : end });
    if (b.endTime > cursor) cursor = b.endTime;
  }
  if (cursor < end) free.push({ startTime: cursor, endTime: end });
  return { busy, free };
}
