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
  // Events first (competitions above others), then tasks by priority-ish order of title.
  const rank = (i: CalendarItem) => (i.kind === "event" ? (i.event.type === "competition" ? 0 : 1) : 2);
  for (const list of map.values()) list.sort((a, b) => rank(a) - rank(b));
  return map;
}
