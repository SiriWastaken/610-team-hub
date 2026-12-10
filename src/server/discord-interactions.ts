import "server-only";
import { parseDateInput, todayIn } from "@/lib/dates";
import { formatDueSoon, formatTaskSummary, splitForDiscord } from "@/lib/discord-format";
import type { Actor, Subteam } from "@/lib/domain";
import { sortSubteams } from "@/lib/ordering";
import { ForbiddenError } from "@/lib/permissions";
import { ValidationError } from "@/lib/validation";
import { col, toProject, toSubteam, toTask, toUser } from "./collections";
import { actorForDiscord, linkDiscord, unlinkDiscord } from "./services/discord-link";
import { ConflictError, NotFoundError } from "./services/common";
import { createTask, setTaskStatus } from "./services/tasks";
import { APP_NAME } from "@/lib/brand";

// The slice of Discord's interaction payload these commands read.
interface Option {
  name: string;
  value?: string | number | boolean;
  options?: Option[];
  focused?: boolean;
}
export interface Interaction {
  type: number;
  token: string;
  application_id: string;
  channel_id?: string;
  member?: { user: { id: string } };
  user?: { id: string };
  data?: { name: string; options?: Option[] };
}

export const PING = 1;
export const COMMAND = 2;
export const AUTOCOMPLETE = 4;
const EPHEMERAL = 64;

const NOT_LINKED = `Your Discord account is not linked to ${APP_NAME} yet. In ${APP_NAME}, click the Discord button at the bottom of the sidebar, then run \`/link\` here with the code it shows.`;
const clean = (title: string) => title.replace(/\*/g, "");

const userId = (i: Interaction) => (i.member?.user ?? i.user)?.id ?? "";
const sub = (i: Interaction) => i.data?.options?.[0];
/** An option's value, from the subcommand when there is one. */
const option = (i: Interaction, name: string): string | undefined => {
  const s = sub(i);
  const list = s?.options && s.name !== name ? s.options : (i.data?.options ?? []);
  const value = list.find((o) => o.name === name)?.value;
  return value === undefined ? undefined : String(value);
};

/** Board and due are for the channel; everything else is private to whoever ran it. */
export const isPublic = (i: Interaction) => i.data?.name === "tasks" && ["board", "due"].includes(sub(i)?.name ?? "");
/** The flags Discord expects on the deferred reply and on every message after it. */
export const flagsFor = (i: Interaction) => (isPublic(i) ? 0 : EPHEMERAL);

const subteams = async () => sortSubteams((await col("subteams").get()).docs.map(toSubteam));
const names = async () => {
  const [users, projects] = await Promise.all([col("users").select("displayName").get(), col("projects").select("name").get()]);
  return {
    assigneeNames: Object.fromEntries(users.docs.map((d) => [d.id, toUser(d).displayName])),
    projectNames: Object.fromEntries(projects.docs.map((d) => [d.id, toProject(d).name])),
  };
};
const myOpenTasks = async (actor: Actor) =>
  (await col("tasks").where("assigneeIds", "array-contains", actor.uid).get()).docs.map(toTask).filter((t) => t.status !== "completed");

/** The subteam named in the command, else the one whose channel this is. */
async function pickSubteam(i: Interaction): Promise<Subteam | undefined> {
  const all = await subteams();
  const wanted = option(i, "subteam");
  return wanted ? all.find((s) => s.id === wanted) : all.find((s) => s.discordChannelId === i.channel_id);
}

async function show(i: Interaction, kind: "board" | "due"): Promise<string> {
  const subteam = await pickSubteam(i);
  if (!subteam) return "Pick a subteam, or use this in a subteam's channel.";
  const [n, team] = await Promise.all([names(), col("tasks").where("subteamId", "==", subteam.id).get()]);
  const options = { subteamName: subteam.name, tasks: team.docs.map(toTask), today: todayIn(), ...n };
  return kind === "board" ? formatTaskSummary(options) : formatDueSoon(options) || `${subteam.name}: nothing due today or tomorrow.`;
}

/** Board and due need no link. The rest act as the linked Team Hub person, through the same services as the website. */
async function act(i: Interaction, command: string): Promise<string> {
  const actor = await actorForDiscord(userId(i));
  if (!actor) return NOT_LINKED;
  if (command === "mine") {
    const text = formatTaskSummary({ subteamName: actor.displayName, tasks: await myOpenTasks(actor), today: todayIn(), ...(await names()) });
    return text.length > 1900 ? `${text.slice(0, 1890)}...` : text;
  }
  if (command === "add") {
    const all = await subteams();
    const subteam = (await pickSubteam(i)) ?? (all.length === 1 ? all[0] : undefined);
    if (!subteam) return "Pick a subteam, or use this in a subteam's channel.";
    const dueText = option(i, "due");
    const dueDate = dueText ? parseDateInput(dueText, todayIn()) : null;
    if (dueText && !dueDate) return `I could not read "${dueText}" as a date. Try "friday" or "jan 9".`;
    const task = await createTask(actor, { title: option(i, "title"), subteamId: subteam.id, dueDate });
    return `Added **${clean(task.title)}** to ${subteam.name}${dueDate ? `, due ${dueDate}` : ""}.`;
  }
  const task = (await myOpenTasks(actor)).find((t) => t.id === option(i, "task"));
  if (!task) return "I could not find that task among your open ones.";
  await setTaskStatus(actor, { taskId: task.id, status: "completed" });
  return `Marked **${clean(task.title)}** done.`;
}

/** What to say back to a slash command: one or more messages, each under Discord's length limit. Never throws. */
export async function runCommand(i: Interaction): Promise<string[]> {
  try {
    const name = i.data?.name;
    if (name === "link") return [`Linked to **${await linkDiscord(option(i, "code") ?? "", userId(i))}** in ${APP_NAME}.`];
    if (name === "unlink") {
      const actor = await actorForDiscord(userId(i));
      if (actor) await unlinkDiscord(actor.uid);
      return [actor ? "Unlinked." : "This Discord account was not linked."];
    }
    const command = sub(i)?.name ?? "";
    if (name !== "tasks") return ["I do not know that command."];
    return splitForDiscord(command === "board" || command === "due" ? await show(i, command) : await act(i, command));
  } catch (e) {
    const known = e instanceof ForbiddenError || e instanceof ValidationError || e instanceof NotFoundError || e instanceof ConflictError;
    if (!known) console.error("[discord]", e);
    return [known ? (e as Error).message : "Something went wrong. Try again in a moment."];
  }
}

/** Choices for an option being typed: subteams, or the caller's own open tasks. */
export async function autocomplete(i: Interaction): Promise<{ name: string; value: string }[]> {
  const focused = (sub(i)?.options ?? []).find((o) => o.focused);
  const typed = String(focused?.value ?? "").toLowerCase();
  const choices =
    focused?.name === "task"
      ? await (async () => {
          const actor = await actorForDiscord(userId(i));
          return (actor ? await myOpenTasks(actor) : []).map((t) => ({ name: t.title.slice(0, 100), value: t.id }));
        })()
      : (await subteams()).map((s) => ({ name: s.name, value: s.id }));
  return choices.filter((c) => c.name.toLowerCase().includes(typed)).slice(0, 25);
}

/** Sends the answer to a deferred command: the first message replaces "thinking...", the rest are follow-ups. */
export async function deliver(i: Interaction, parts: string[], fetchImpl: typeof fetch = fetch): Promise<void> {
  const base = `https://discord.com/api/v10/webhooks/${i.application_id}/${i.token}`;
  const send = (url: string, method: string, content: string) =>
    fetchImpl(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content, flags: flagsFor(i), allowed_mentions: { parse: [] } }),
      signal: AbortSignal.timeout(10_000),
    });
  const [first, ...rest] = parts;
  const r = await send(`${base}/messages/@original`, "PATCH", first);
  if (!r.ok) console.error(`[discord] could not answer a command: ${r.status}`);
  for (const part of rest) await send(base, "POST", part);
}
