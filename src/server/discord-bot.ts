import "server-only";
import {
  Client,
  GatewayIntentBits,
  MessageFlags,
  SlashCommandBuilder,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
} from "discord.js";
import { minutesIntoDay, parseDateInput, todayIn, dayOfWeek } from "@/lib/dates";
import { formatDueSoon, formatTaskSummary, splitForDiscord } from "@/lib/discord-format";
import type { Actor } from "@/lib/domain";
import { formatReminder, nextExecMeeting, reminderDue } from "@/lib/exec-reminder";
import { ForbiddenError } from "@/lib/permissions";
import { ValidationError } from "@/lib/validation";
import { col, toDiscordSettings, toEvent, toProject, toSubteam, toTask, toUser } from "./collections";
import { actorForDiscord, linkDiscord, unlinkDiscord } from "./services/discord-link";
import { ConflictError, NotFoundError } from "./services/common";
import { createTask, setTaskStatus } from "./services/tasks";

/** Hour (team time) of the daily due-soon post. */
const DIGEST_HOUR = 8;
const NO_PINGS = { parse: [] as never[] };
const NOT_LINKED = "Your Discord account is not linked to Team Hub yet. In Team Hub, click the Discord button at the bottom of the sidebar, then run `/link` here with the code it shows.";
const clean = (title: string) => title.replace(/\*/g, "");

const commands = [
  new SlashCommandBuilder()
    .setName("tasks")
    .setDescription("Team Hub tasks")
    .addSubcommand((s) =>
      s
        .setName("board")
        .setDescription("Open tasks, grouped by urgency")
        .addStringOption((o) => o.setName("subteam").setDescription("Defaults to this channel's subteam").setAutocomplete(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("due")
        .setDescription("Overdue and due today or tomorrow")
        .addStringOption((o) => o.setName("subteam").setDescription("Defaults to this channel's subteam").setAutocomplete(true)),
    )
    .addSubcommand((s) => s.setName("mine").setDescription("Your open tasks"))
    .addSubcommand((s) =>
      s
        .setName("add")
        .setDescription("Add a task")
        .addStringOption((o) => o.setName("title").setDescription("What needs doing").setRequired(true).setMaxLength(200))
        .addStringOption((o) => o.setName("subteam").setDescription("Defaults to this channel's subteam").setAutocomplete(true))
        .addStringOption((o) => o.setName("due").setDescription("A date, like friday or jan 9")),
    )
    .addSubcommand((s) =>
      s
        .setName("done")
        .setDescription("Mark one of your tasks done")
        .addStringOption((o) => o.setName("task").setDescription("Your task").setRequired(true).setAutocomplete(true)),
    ),
  new SlashCommandBuilder()
    .setName("link")
    .setDescription("Link your Discord account to Team Hub")
    .addStringOption((o) => o.setName("code").setDescription("The code Team Hub shows you").setRequired(true)),
  new SlashCommandBuilder().setName("unlink").setDescription("Unlink your Discord account from Team Hub"),
].map((c) => c.toJSON());

/** Starts the bot once per server process: slash commands, channel notifications and the scheduled posts. */
export async function startDiscordBot(token: string): Promise<void> {
  const g = globalThis as { __discordBot?: Client };
  if (g.__discordBot) return;
  const client = (g.__discordBot = new Client({ intents: [GatewayIntentBits.Guilds] }));

  const subteams = async () => (await col("subteams").orderBy("order").get()).docs.map(toSubteam);
  const names = async () => {
    const [users, projects] = await Promise.all([col("users").get(), col("projects").get()]);
    const people = users.docs.map(toUser);
    return {
      assigneeNames: Object.fromEntries(people.map((u) => [u.uid, u.displayName])),
      discordIds: Object.fromEntries(people.flatMap((u) => (u.discordId ? [[u.uid, u.discordId]] : []))),
      projectNames: Object.fromEntries(projects.docs.map((d) => [d.id, toProject(d).name])),
    };
  };
  /** Posts to a channel. Only the users and roles named here are pinged. */
  const post = async (channelId: string | null, text: string, ping: { users?: string[]; roles?: string[] } = {}) => {
    if (!channelId || !text) return;
    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel?.isSendable()) return;
    const parts = splitForDiscord(text);
    for (const [n, part] of parts.entries()) await channel.send({ content: part, allowedMentions: n === 0 ? { parse: [], ...ping } : NO_PINGS });
  };

  async function subteamText(subteamId: string, kind: "board" | "due"): Promise<string> {
    const [all, n, team] = await Promise.all([subteams(), names(), col("tasks").where("subteamId", "==", subteamId).get()]);
    const subteam = all.find((s) => s.id === subteamId);
    if (!subteam) return "That subteam does not exist.";
    const options = { subteamName: subteam.name, tasks: team.docs.map(toTask), today: todayIn(), ...n };
    return kind === "board" ? formatTaskSummary(options) : formatDueSoon(options) || `${subteam.name}: nothing due today or tomorrow.`;
  }

  // Slash commands. Board and due are read-only and need no link. The rest act as the linked Team Hub person,
  // through the same services (and so the same role checks) as the website.
  const say = (i: ChatInputCommandInteraction, content: string) =>
    i.deferred || i.replied
      ? i.editReply({ content, allowedMentions: NO_PINGS })
      : i.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: NO_PINGS });

  /** The subteam named in the command, else the one whose channel this is. */
  async function pickSubteam(i: ChatInputCommandInteraction) {
    const all = await subteams();
    const wanted = i.options.getString("subteam");
    return wanted ? all.find((s) => s.id === wanted) : all.find((s) => s.discordChannelId === i.channelId);
  }

  async function show(i: ChatInputCommandInteraction, kind: "board" | "due") {
    const subteam = await pickSubteam(i);
    if (!subteam) return void (await say(i, "Pick a subteam, or use this in a subteam's channel."));
    await i.deferReply();
    const [first, ...rest] = splitForDiscord(await subteamText(subteam.id, kind));
    await i.editReply({ content: first, allowedMentions: NO_PINGS });
    for (const part of rest) await i.followUp({ content: part, allowedMentions: NO_PINGS });
  }

  const myOpenTasks = async (actor: Actor) =>
    (await col("tasks").where("assigneeIds", "array-contains", actor.uid).get()).docs.map(toTask).filter((t) => t.status !== "completed");

  async function act(i: ChatInputCommandInteraction, sub: string) {
    const actor = await actorForDiscord(i.user.id);
    if (!actor) return void (await say(i, NOT_LINKED));
    if (sub === "mine") {
      const n = await names();
      const text = formatTaskSummary({ subteamName: actor.displayName, tasks: await myOpenTasks(actor), today: todayIn(), ...n });
      return void (await say(i, text.length > 1900 ? `${text.slice(0, 1890)}...` : text));
    }
    if (sub === "add") {
      const subteam = (await pickSubteam(i)) ?? ((await subteams()).length === 1 ? (await subteams())[0] : undefined);
      if (!subteam) return void (await say(i, "Pick a subteam, or use this in a subteam's channel."));
      const dueText = i.options.getString("due");
      const dueDate = dueText ? parseDateInput(dueText, todayIn()) : null;
      if (dueText && !dueDate) return void (await say(i, `I could not read "${dueText}" as a date. Try "friday" or "jan 9".`));
      const task = await createTask(actor, { title: i.options.getString("title", true), subteamId: subteam.id, dueDate });
      return void (await say(i, `Added **${clean(task.title)}** to ${subteam.name}${dueDate ? `, due ${dueDate}` : ""}.`));
    }
    const task = (await myOpenTasks(actor)).find((t) => t.id === i.options.getString("task", true));
    if (!task) return void (await say(i, "I could not find that task among your open ones."));
    await setTaskStatus(actor, { taskId: task.id, status: "completed" });
    await say(i, `Marked **${clean(task.title)}** done.`);
  }

  async function onCommand(i: ChatInputCommandInteraction) {
    try {
      if (i.commandName === "link") {
        const name = await linkDiscord(i.options.getString("code", true), i.user.id);
        return void (await say(i, `Linked to **${name}** in Team Hub.`));
      }
      if (i.commandName === "unlink") {
        const actor = await actorForDiscord(i.user.id);
        if (actor) await unlinkDiscord(actor.uid);
        return void (await say(i, actor ? "Unlinked." : "This Discord account was not linked."));
      }
      const sub = i.options.getSubcommand();
      if (sub === "board" || sub === "due") return await show(i, sub);
      await act(i, sub);
    } catch (e) {
      const known = e instanceof ForbiddenError || e instanceof ValidationError || e instanceof NotFoundError || e instanceof ConflictError;
      if (!known) console.error("[discord]", e);
      await say(i, known ? (e as Error).message : "Something went wrong. Try again in a moment.").catch(() => null);
    }
  }

  async function onAutocomplete(i: AutocompleteInteraction) {
    const focused = i.options.getFocused(true);
    const typed = focused.value.toLowerCase();
    const choices =
      focused.name === "task"
        ? await (async () => {
            const actor = await actorForDiscord(i.user.id);
            return (actor ? await myOpenTasks(actor) : []).map((t) => ({ name: t.title.slice(0, 100), value: t.id }));
          })()
        : (await subteams()).map((s) => ({ name: s.name, value: s.id }));
    await i.respond(choices.filter((c) => c.name.toLowerCase().includes(typed)).slice(0, 25));
  }

  client.on("interactionCreate", (i) => {
    const run = i.isChatInputCommand() ? onCommand(i) : i.isAutocomplete() ? onAutocomplete(i) : null;
    run?.catch((e) => console.error("[discord]", e));
  });

  // Notifications. The first snapshot is existing data, so only later changes post. Linked people are pinged.
  function watchTasks() {
    const assigned = new Map<string, string[]>();
    let ready = false;
    col("tasks").onSnapshot(
      async (snap) => {
        if (!ready) {
          snap.docs.forEach((d) => assigned.set(d.id, toTask(d).assigneeIds));
          ready = true;
          return;
        }
        for (const c of snap.docChanges()) {
          if (c.type === "removed") {
            assigned.delete(c.doc.id);
            continue;
          }
          const task = toTask(c.doc);
          const before = assigned.get(task.id) ?? [];
          assigned.set(task.id, task.assigneeIds);
          const added = task.assigneeIds.filter((id) => !before.includes(id));
          if (added.length === 0) continue;
          const [{ assigneeNames, discordIds }, team] = await Promise.all([names(), col("subteams").doc(task.subteamId).get()]);
          const who = added.map((id) => (discordIds[id] ? `<@${discordIds[id]}>` : `**${assigneeNames[id] ?? "Someone"}**`)).join(", ");
          await post(team.get("discordChannelId") ?? null, `${who} assigned to **${clean(task.title)}**`, { users: added.flatMap((id) => discordIds[id] ?? []) });
        }
      },
      (e) => console.error("[discord] tasks listener:", e),
    );
  }

  function watchMentions() {
    const started = Date.now();
    col("notifications")
      .where("kind", "==", "task")
      .onSnapshot(
        async (snap) => {
          for (const c of snap.docChanges().filter((c) => c.type === "added")) {
            const n = c.doc.data();
            // Skip what existed before the bot started. Journal mentions stay private to the app.
            if ((n.createdAt?.toMillis?.() ?? 0) < started) continue;
            const [task, user] = await Promise.all([col("tasks").doc(n.taskId).get(), col("users").doc(n.uid).get()]);
            if (!task.exists) continue;
            const team = await col("subteams").doc(task.get("subteamId")).get();
            const person = toUser(user);
            const who = person.discordId ? `<@${person.discordId}>` : `**${person.displayName}**`;
            await post(team.get("discordChannelId") ?? null, `**${n.byName}** mentioned ${who} on **${clean(String(task.get("title")))}**`, { users: person.discordId ? [person.discordId] : [] });
          }
        },
        (e) => console.error("[discord] mentions listener:", e),
      );
  }

  // Scheduled posts. The date each last went out is kept in settings/discordBot, so restarts do not repeat them.
  const state = col("settings").doc("discordBot");
  /** The day each last ran in this process, so a finished day costs no reads. */
  const ran: Record<string, string> = {};

  /** Once a day after DIGEST_HOUR, to each subteam's channel, pinging the subteam's role. */
  async function digest() {
    const today = todayIn();
    if (ran.digest === today || minutesIntoDay() < DIGEST_HOUR * 60) return;
    ran.digest = today;
    if ((await state.get()).get("lastDigest") === today) return;
    await state.set({ lastDigest: today }, { merge: true });
    const [all, n, tasks] = await Promise.all([subteams(), names(), col("tasks").get()]);
    const list = tasks.docs.map(toTask);
    for (const s of all) {
      const text = formatDueSoon({ subteamName: s.name, tasks: list.filter((t) => t.subteamId === s.id), today, ...n });
      await post(s.discordChannelId, text && s.discordRoleId ? `<@&${s.discordRoleId}>\n${text}` : text, { roles: s.discordRoleId ? [s.discordRoleId] : [] });
    }
  }

  /** The exec meeting nudge, on the days and at the time set in Admin. */
  async function execReminder() {
    const today = todayIn();
    if (ran.exec === today) return;
    const [settingsDoc, stateDoc] = await Promise.all([col("settings").doc("app").get(), state.get()]);
    const { execRoleId, execChannelId, reminder } = toDiscordSettings(settingsDoc.get("discord"));
    const now = { date: today, weekday: dayOfWeek(today), minutes: minutesIntoDay() };
    if (!execChannelId || !reminderDue(reminder, now, stateDoc.get("lastExecReminder") ?? null)) return;
    ran.exec = today;
    await state.set({ lastExecReminder: today }, { merge: true });
    const events = (await col("events").where("startDate", ">=", today).orderBy("startDate").limit(50).get()).docs.map(toEvent);
    await post(execChannelId, formatReminder({ roleId: execRoleId, reminder, meeting: nextExecMeeting(events, today, reminder.keyword) }), { roles: execRoleId ? [execRoleId] : [] });
  }

  client.once("clientReady", async () => {
    // Creating by name only touches our own commands, so another bot using this token keeps its own.
    // Per server, so they show up at once (global commands can take up to an hour).
    for (const guild of client.guilds.cache.values())
      await Promise.all(commands.map((c) => guild.commands.create(c))).then(
        () => console.log(`[discord] commands ready in ${guild.name}`),
        (e) => console.error(`[discord] could not add commands in ${guild.name} (re-invite the bot with the applications.commands scope):`, e.message),
      );
    if (client.guilds.cache.size === 0) console.error("[discord] the bot is not in any server");
    watchTasks();
    watchMentions();
    const tick = () => Promise.all([digest(), execReminder()]).catch((e) => console.error("[discord] schedule:", e));
    tick();
    setInterval(tick, 60_000).unref();
    console.log(`[discord] bot online as ${client.user?.tag}`);
  });
  client.on("error", (e) => console.error("[discord]", e));
  await client.login(token).catch((e) => {
    g.__discordBot = undefined;
    console.error("[discord] login failed:", (e as Error).message);
  });
}
