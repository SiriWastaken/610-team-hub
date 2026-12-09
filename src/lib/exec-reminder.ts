import { formatDate } from "./dates";
import { formatTime } from "./agenda";
import type { DateString, ExecReminder, TeamEvent } from "./domain";

/** How long after its time a reminder may still go out, so a late restart does not post it at midnight. */
const GRACE_MINUTES = 180;

/** Whether the reminder should be posted now: one of its days, at or after its time, and not already sent today. */
export function reminderDue(r: ExecReminder, now: { date: DateString; weekday: number; minutes: number }, lastSent: DateString | null): boolean {
  const [h, m] = r.time.split(":").map(Number);
  const at = h * 60 + m;
  return r.enabled && r.days.includes(now.weekday) && lastSent !== now.date && now.minutes >= at && now.minutes < at + GRACE_MINUTES;
}

/** The next meeting (today or later) whose title contains the keyword; any meeting when the keyword is empty. */
export function nextExecMeeting(events: TeamEvent[], today: DateString, keyword: string): TeamEvent | undefined {
  const k = keyword.trim().toLowerCase();
  return events
    .filter((e) => e.type === "meeting" && e.endDate >= today && e.title.toLowerCase().includes(k))
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || (a.startTime ?? "").localeCompare(b.startTime ?? ""))[0];
}

/** The post: the role ping, the next meeting, the custom message, then the agenda link. */
export function formatReminder(o: { roleId: string | null; reminder: ExecReminder; meeting: TeamEvent | undefined }): string {
  const { roleId, reminder, meeting } = o;
  const when = meeting ? `${formatDate(meeting.startDate, "weekday")}${meeting.startTime ? ` at ${formatTime(meeting.startTime)}` : ""}` : "";
  return [
    roleId ? `<@&${roleId}>` : "",
    meeting ? `Next exec meeting: **${meeting.title.replace(/\*/g, "")}**, ${when}.` : "There is no exec meeting on the calendar yet.",
    reminder.message,
    reminder.agendaUrl,
  ]
    .filter(Boolean)
    .join("\n");
}
