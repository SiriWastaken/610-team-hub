import { diffDays, formatDate } from "./dates";
import { PRIORITY_LABELS, STATUS_LABELS, type DateString, type Task } from "./domain";

export const DISCORD_MESSAGE_LIMIT = 2000;

interface SummaryOptions {
  subteamName: string;
  tasks: Task[];
  today: DateString;
  assigneeNames: Record<string, string>;
  projectNames: Record<string, string>;
}

function line(t: Task, o: SummaryOptions): string {
  const parts = [`- **${t.title.replace(/\*/g, "")}**`];
  const meta: string[] = [];
  if (t.dueDate) meta.push(`due ${formatDate(t.dueDate)}`);
  if (t.status !== "not_started") meta.push(STATUS_LABELS[t.status].toLowerCase());
  if (t.priority === "high" || t.priority === "urgent") meta.push(PRIORITY_LABELS[t.priority].toLowerCase());
  const names = t.assigneeIds.flatMap((id) => o.assigneeNames[id] ?? []);
  if (names.length) meta.push(names.join(", "));
  if (t.projectId && o.projectNames[t.projectId]) meta.push(o.projectNames[t.projectId]);
  if (meta.length) parts.push(`(${meta.join(", ")})`);
  return parts.join(" ");
}

/** Plain Discord markdown summary of a subteam's outstanding work, grouped by urgency. */
export function formatTaskSummary(o: SummaryOptions): string {
  const open = o.tasks
    .filter((t) => t.status !== "completed")
    .sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || a.title.localeCompare(b.title));
  const header = `**${o.subteamName}: outstanding tasks** (${formatDate(o.today, "weekday")})`;
  if (open.length === 0) return `${header}\nNo outstanding tasks.`;

  const groups: [string, Task[]][] = [
    ["Overdue", open.filter((t) => t.dueDate && t.dueDate < o.today)],
    ["Due in the next 7 days", open.filter((t) => t.dueDate && t.dueDate >= o.today && diffDays(o.today, t.dueDate) <= 7)],
    ["Later", open.filter((t) => t.dueDate && diffDays(o.today, t.dueDate) > 7)],
    ["No due date", open.filter((t) => !t.dueDate)],
  ];
  const sections = groups
    .filter(([, list]) => list.length > 0)
    .map(([title, list]) => [`__${title}__`, ...list.map((t) => line(t, o))].join("\n"));
  return [header, ...sections, `${open.length} open ${open.length === 1 ? "task" : "tasks"}`].join("\n\n");
}

/** Overdue, today and tomorrow, for the morning post and `/tasks due`. Empty when nothing is due. */
export function formatDueSoon(o: SummaryOptions): string {
  const soon = o.tasks
    .filter((t) => t.status !== "completed" && t.dueDate && diffDays(o.today, t.dueDate) <= 1)
    .sort((a, b) => (a.dueDate as string).localeCompare(b.dueDate as string) || a.title.localeCompare(b.title));
  if (soon.length === 0) return "";
  return [`**${o.subteamName}: due soon** (${formatDate(o.today, "weekday")})`, ...soon.map((t) => line(t, o))].join("\n");
}

/** Split on line boundaries so each Discord message stays under the 2000 character limit. */
export function splitForDiscord(text: string, limit = DISCORD_MESSAGE_LIMIT): string[] {
  const out: string[] = [];
  let current = "";
  for (const l of text.split("\n")) {
    const piece = l.length > limit ? `${l.slice(0, limit - 1)}…` : l;
    const next = current ? `${current}\n${piece}` : piece;
    if (next.length > limit) {
      out.push(current);
      current = piece;
    } else current = next;
  }
  if (current) out.push(current);
  return out;
}
