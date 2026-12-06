import type { DateString, Task, TeamEvent } from "./domain";

export type CalendarItem =
  | { kind: "task"; date: DateString; task: Task }
  | { kind: "event"; date: DateString; event: TeamEvent; first: boolean };

/** Map of day -> items: tasks on their due date, events on every day they span. */
export function calendarItems(tasks: Task[], events: TeamEvent[], days: DateString[]): Map<DateString, CalendarItem[]> {
  const map = new Map<DateString, CalendarItem[]>(days.map((d) => [d, []]));
  const first = days[0];
  for (const e of events) {
    for (const d of days) {
      if (d >= e.startDate && d <= e.endDate) map.get(d)?.push({ kind: "event", date: d, event: e, first: d === e.startDate || d === first });
    }
  }
  for (const t of tasks) {
    if (t.dueDate && map.has(t.dueDate)) map.get(t.dueDate)?.push({ kind: "task", date: t.dueDate, task: t });
  }
  for (const list of map.values()) list.sort(byDayOrder);
  return map;
}

/**
 * Order within a day, like Google Calendar: all-day events first (competitions on top), then timed events
 * by start time, then tasks due that day with open ones before finished ones. A multi-day event counts as
 * timed only on its first day.
 */
function byDayOrder(a: CalendarItem, b: CalendarItem): number {
  const key = (i: CalendarItem): [number, string] => {
    if (i.kind === "task") return [3 + Number(i.task.status === "completed"), i.task.title.toLowerCase()];
    const time = i.date === i.event.startDate ? i.event.startTime : null;
    if (!time) return [i.event.type === "competition" ? 0 : 1, i.event.title.toLowerCase()];
    return [2, `${time} ${i.event.title.toLowerCase()}`];
  };
  const [ra, ka] = key(a);
  const [rb, kb] = key(b);
  return ra - rb || ka.localeCompare(kb);
}
