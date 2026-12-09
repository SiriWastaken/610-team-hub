import type { DateString } from "./domain";

/** Team 610 is based in Toronto. Server-side "today" is computed in this zone so it matches what students see. */
export const TEAM_TIME_ZONE = "America/Toronto";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isDateString(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const d = toUTCDate(value);
  return !Number.isNaN(d.getTime()) && fromUTCDate(d) === value;
}

/** Date-only values are handled as UTC midnight so arithmetic never crosses a DST boundary. */
export function toUTCDate(date: DateString): Date {
  return new Date(`${date}T00:00:00Z`);
}

export function fromUTCDate(d: Date): DateString {
  return d.toISOString().slice(0, 10);
}

export function todayIn(timeZone: string = TEAM_TIME_ZONE, now: Date = new Date()): DateString {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Minutes since midnight, in the team's time zone. */
export function minutesIntoDay(timeZone: string = TEAM_TIME_ZONE, now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return get("hour") * 60 + get("minute");
}

export function addDays(date: DateString, days: number): DateString {
  const d = toUTCDate(date);
  d.setUTCDate(d.getUTCDate() + days);
  return fromUTCDate(d);
}

export function diffDays(from: DateString, to: DateString): number {
  return Math.round((toUTCDate(to).getTime() - toUTCDate(from).getTime()) / 86_400_000);
}

export function addMonths(date: DateString, months: number): DateString {
  const d = toUTCDate(date);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  return fromUTCDate(d);
}

export function startOfMonth(date: DateString): DateString {
  return `${date.slice(0, 7)}-01`;
}

/** Weeks start on Sunday, matching North American wall calendars. */
export function startOfWeek(date: DateString): DateString {
  return addDays(date, -toUTCDate(date).getUTCDay());
}

export function dayOfWeek(date: DateString): number {
  return toUTCDate(date).getUTCDay();
}

/** Six full weeks covering the month containing `date`. */
export function monthGridDays(date: DateString): DateString[] {
  const first = startOfWeek(startOfMonth(date));
  return Array.from({ length: 42 }, (_, i) => addDays(first, i));
}

export function rangesOverlap(aStart: DateString, aEnd: DateString, bStart: DateString, bEnd: DateString): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = JSON.stringify(options);
  let f = fmtCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
    fmtCache.set(key, f);
  }
  return f;
}

export function formatDate(date: DateString, style: "short" | "long" | "weekday" | "month" = "short"): string {
  const d = toUTCDate(date);
  switch (style) {
    case "short":
      return fmt({ month: "short", day: "numeric" }).format(d);
    case "long":
      return fmt({ weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(d);
    case "weekday":
      return fmt({ weekday: "short", month: "short", day: "numeric" }).format(d);
    case "month":
      return fmt({ month: "long", year: "numeric" }).format(d);
  }
}

/** "Today", "Tomorrow", "In 3 days", "2 days ago", or a short date. */
export function relativeDay(date: DateString, today: DateString): string {
  const n = diffDays(today, date);
  if (n === 0) return "Today";
  if (n === 1) return "Tomorrow";
  if (n === -1) return "Yesterday";
  if (n > 1 && n < 7) return `In ${n} days`;
  if (n < -1 && n > -7) return `${-n} days ago`;
  return formatDate(date);
}

export function formatTimestamp(ms: number): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: TEAM_TIME_ZONE,
  }).format(new Date(ms));
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * A date typed by hand: "2027-01-09", "1/9", "1/9/27", "Jan 9", "9 Jan 2027", "today", "tomorrow".
 * Without a year it means the next time that day comes round, counting the last two months as recent.
 */
export function parseDateInput(text: string, today: DateString): DateString | null {
  const t = text.trim().toLowerCase().replace(/,/g, " ").replace(/\s+/g, " ");
  if (!t) return null;
  if (t === "today") return today;
  if (t === "tomorrow") return addDays(today, 1);
  if (t === "yesterday") return addDays(today, -1);
  if (isDateString(t)) return t;
  let m: RegExpMatchArray | null;
  let month = 0;
  let day = 0;
  let year: number | null = null;
  if ((m = t.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/))) [month, day, year] = [+m[1], +m[2], m[3] ? +m[3] : null];
  else if ((m = t.match(/^([a-z]+)\.? (\d{1,2})(?:st|nd|rd|th)?(?: (\d{4}))?$/))) [month, day, year] = [MONTHS.indexOf(m[1].slice(0, 3)) + 1, +m[2], m[3] ? +m[3] : null];
  else if ((m = t.match(/^(\d{1,2})(?:st|nd|rd|th)? ([a-z]+)\.?(?: (\d{4}))?$/))) [month, day, year] = [MONTHS.indexOf(m[2].slice(0, 3)) + 1, +m[1], m[3] ? +m[3] : null];
  else return null;
  if (year !== null && year < 100) year += 2000;
  const pad = (n: number) => String(n).padStart(2, "0");
  const build = (y: number) => `${y}-${pad(month)}-${pad(day)}`;
  const thisYear = +today.slice(0, 4);
  let date = build(year ?? thisYear);
  if (year === null && isDateString(date) && diffDays(date, today) > 60) date = build(thisYear + 1);
  return isDateString(date) ? date : null;
}
