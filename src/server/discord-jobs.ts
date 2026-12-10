import "server-only";
import { sortSubteams } from "@/lib/ordering";
import { dayOfWeek, minutesIntoDay, todayIn } from "@/lib/dates";
import { formatDueSoon } from "@/lib/discord-format";
import { formatReminder, nextExecMeeting, reminderDue } from "@/lib/exec-reminder";
import { col, toDiscordSettings, toEvent, toProject, toSubteam, toTask, toUser } from "./collections";
import { sendToChannel } from "./services/discord";

/** Hour (team time) before which the due-soon post is not sent. */
const DIGEST_HOUR = 8;
/** The day each job last posted is kept here, so running a job twice in a day posts once. */
const state = () => col("settings").doc("discordBot");

/** Each subteam's due-soon list, to its channel, pinging the subteam's role. Once a day, from 8 AM. Returns how many posts went out. */
export async function runDigest(): Promise<number> {
  const today = todayIn();
  if (minutesIntoDay() < DIGEST_HOUR * 60 || (await state().get()).get("lastDigest") === today) return 0;
  await state().set({ lastDigest: today }, { merge: true });
  const [subteams, users, projects, tasks] = await Promise.all([
    col("subteams").get(),
    col("users").select("displayName").get(),
    col("projects").select("name").get(),
    col("tasks").get(),
  ]);
  const all = tasks.docs.map(toTask);
  let posted = 0;
  for (const s of sortSubteams(subteams.docs.map(toSubteam))) {
    const text = formatDueSoon({
      subteamName: s.name,
      tasks: all.filter((t) => t.subteamId === s.id),
      today,
      assigneeNames: Object.fromEntries(users.docs.map((d) => [d.id, toUser(d).displayName])),
      projectNames: Object.fromEntries(projects.docs.map((d) => [d.id, toProject(d).name])),
    });
    if (!text || !s.discordChannelId) continue;
    await sendToChannel(s.discordChannelId, s.discordRoleId ? `<@&${s.discordRoleId}>\n${text}` : text, { roles: s.discordRoleId ? [s.discordRoleId] : [] });
    posted++;
  }
  return posted;
}

/** The exec meeting nudge, on the days set in Admin and not before the time set there. Returns how many posts went out. */
export async function runExecReminder(): Promise<number> {
  const [settingsDoc, stateDoc] = await Promise.all([col("settings").doc("app").get(), state().get()]);
  const { execRoleId, execChannelId, reminder } = toDiscordSettings(settingsDoc.get("discord"));
  const today = todayIn();
  const now = { date: today, weekday: dayOfWeek(today), minutes: minutesIntoDay() };
  if (!execChannelId || !reminderDue(reminder, now, stateDoc.get("lastExecReminder") ?? null)) return 0;
  await state().set({ lastExecReminder: today }, { merge: true });
  const events = (await col("events").where("startDate", ">=", today).orderBy("startDate").limit(50).get()).docs.map(toEvent);
  const meeting = nextExecMeeting(events, today, reminder.keyword);
  await sendToChannel(execChannelId, formatReminder({ roleId: execRoleId, reminder, meeting }), { roles: execRoleId ? [execRoleId] : [] });
  return 1;
}
