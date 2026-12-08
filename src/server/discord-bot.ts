import "server-only";
import { Client, GatewayIntentBits, MessageFlags, type AutocompleteInteraction, type ChatInputCommandInteraction } from "discord.js";
import type { Task } from "@/lib/domain";
import { todayIn } from "@/lib/dates";
import { formatDueSoon, formatTaskSummary, splitForDiscord } from "@/lib/discord-format";
import { col, toProject, toSubteam, toTask, toUser } from "./collections";
import { db } from "./firebase-admin";

/** Hour (team time) of the daily due-soon post. */
const DIGEST_HOUR = 8;

const NO_PINGS = { parse: [] as never[] };

/** Starts the bot once per server process: slash commands, channel notifications and the daily due-soon post. */
export async function startDiscordBot(token: string): Promise<void> {
  const g = globalThis as { __discordBot?: Client };
  if (g.__discordBot) return;
  const client = (g.__discordBot = new Client({ intents: [GatewayIntentBits.Guilds] }));

  const subteams = async () => (await col("subteams").orderBy("order").get()).docs.map(toSubteam);
  const names = async () => {
    const [users, projects] = await Promise.all([col("users").get(), col("projects").get()]);
    return {
      assigneeNames: Object.fromEntries(users.docs.map((d) => [d.id, toUser(d).displayName])),
      projectNames: Object.fromEntries(projects.docs.map((d) => [d.id, toProject(d).name])),
    };
  };
  const post = async (channelId: string | null, text: string) => {
    if (!channelId || !text) return;
    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (channel?.isSendable()) for (const part of splitForDiscord(text)) await channel.send({ content: part, allowedMentions: NO_PINGS });
  };

  async function subteamText(subteamId: string, kind: "board" | "due"): Promise<string> {
    const [all, n, team] = await Promise.all([subteams(), names(), col("tasks").where("subteamId", "==", subteamId).get()]);
    const subteam = all.find((s) => s.id === subteamId);
    if (!subteam) return "That subteam does not exist.";
    const options = { subteamName: subteam.name, tasks: team.docs.map(toTask), today: todayIn(), ...n };
    return kind === "board" ? formatTaskSummary(options) : formatDueSoon(options) || `${subteam.name}: nothing due today or tomorrow.`;
  }

  // Slash commands. Read-only: Discord accounts are not linked to Team Hub accounts, so there is no role to check.
  async function onCommand(i: ChatInputCommandInteraction) {
    const kind = i.options.getSubcommand() as "board" | "due";
    const all = await subteams();
    const wanted = i.options.getString("subteam");
    const subteam = wanted
      ? all.find((s) => s.id === wanted)
      : all.find((s) => s.discordChannelId === i.channelId);
    if (!subteam) return void (await i.reply({ content: "Pick a subteam, or use this in a subteam's channel.", flags: MessageFlags.Ephemeral }));
    await i.deferReply();
    const [first, ...rest] = splitForDiscord(await subteamText(subteam.id, kind));
    await i.editReply({ content: first, allowedMentions: NO_PINGS });
    for (const part of rest) await i.followUp({ content: part, allowedMentions: NO_PINGS });
  }
  async function onAutocomplete(i: AutocompleteInteraction) {
    const typed = i.options.getFocused().toLowerCase();
    const all = await subteams();
    await i.respond(all.filter((s) => s.name.toLowerCase().includes(typed)).slice(0, 25).map((s) => ({ name: s.name, value: s.id })));
  }
  client.on("interactionCreate", (i) => {
    const run = i.isChatInputCommand() && i.commandName === "tasks" ? onCommand(i) : i.isAutocomplete() ? onAutocomplete(i) : null;
    run?.catch((e) => console.error("[discord]", e));
  });

  // Notifications. The first snapshot is existing data, so only later changes post.
  function watchTasks() {
    const assigned = new Map<string, string[]>();
    let ready = false;
    col("tasks").onSnapshot(async (snap) => {
      const changes = snap.docChanges();
      if (!ready) {
        snap.docs.forEach((d) => assigned.set(d.id, toTask(d).assigneeIds));
        ready = true;
        return;
      }
      for (const c of changes) {
        if (c.type === "removed") {
          assigned.delete(c.doc.id);
          continue;
        }
        const task = toTask(c.doc);
        const before = assigned.get(task.id) ?? [];
        assigned.set(task.id, task.assigneeIds);
        const added = task.assigneeIds.filter((id) => !before.includes(id));
        if (added.length === 0) continue;
        const [{ assigneeNames }, team] = await Promise.all([names(), col("subteams").doc(task.subteamId).get()]);
        const who = added.flatMap((id) => assigneeNames[id] ?? []).join(", ");
        await post(team.get("discordChannelId") ?? null, `**${who}** assigned to **${task.title.replace(/\*/g, "")}**`);
      }
    }, (e) => console.error("[discord] tasks listener:", e));
  }

  function watchMentions() {
    const started = Date.now();
    col("notifications").where("kind", "==", "task").onSnapshot(async (snap) => {
      for (const c of snap.docChanges().filter((c) => c.type === "added")) {
        const n = c.doc.data();
        // Skip what existed before the bot started. Journal mentions stay private to the app.
        if ((n.createdAt?.toMillis?.() ?? 0) < started) continue;
        const [task, user] = await Promise.all([col("tasks").doc(n.taskId).get(), col("users").doc(n.uid).get()]);
        if (!task.exists) continue;
        const team = await col("subteams").doc(task.get("subteamId")).get();
        await post(team.get("discordChannelId") ?? null, `**${n.byName}** mentioned **${toUser(user).displayName}** on **${String(task.get("title")).replace(/\*/g, "")}**`);
      }
    }, (e) => console.error("[discord] mentions listener:", e));
  }

  // Once a day after DIGEST_HOUR, per subteam channel. The date is stored so restarts do not repeat it.
  async function digest() {
    const today = todayIn();
    const hour = Number(new Intl.DateTimeFormat("en-CA", { hour: "numeric", hourCycle: "h23", timeZone: "America/Toronto" }).format(new Date()));
    const ref = col("settings").doc("discordBot");
    if (hour < DIGEST_HOUR || (await ref.get()).get("lastDigest") === today) return;
    await ref.set({ lastDigest: today }, { merge: true });
    const [all, n, tasks] = await Promise.all([subteams(), names(), col("tasks").get()]);
    const list: Task[] = tasks.docs.map(toTask);
    for (const s of all)
      await post(s.discordChannelId, formatDueSoon({ subteamName: s.name, tasks: list.filter((t) => t.subteamId === s.id), today, ...n }));
  }

  client.once("clientReady", async () => {
    // Creating by name only touches /tasks, so another bot using this token keeps its own commands.
    const sub = (name: string, description: string) => ({
      type: 1, name, description,
      options: [{ type: 3, name: "subteam", description: "Defaults to this channel's subteam", autocomplete: true }],
    });
    const command = {
      name: "tasks",
      description: "Team Hub tasks",
      options: [sub("board", "Open tasks, grouped by urgency"), sub("due", "Overdue and due today or tomorrow")],
    } as never;
    // Per server, so it shows up at once (global commands can take up to an hour).
    for (const guild of client.guilds.cache.values())
      await guild.commands.create(command).then(
        () => console.log(`[discord] /tasks ready in ${guild.name}`),
        (e) => console.error(`[discord] could not add /tasks in ${guild.name} (re-invite the bot with the applications.commands scope):`, e.message),
      );
    if (client.guilds.cache.size === 0) console.error("[discord] the bot is not in any server");
    watchTasks();
    watchMentions();
    const tick = () => digest().catch((e) => console.error("[discord] digest:", e));
    tick();
    setInterval(tick, 30 * 60_000).unref();
    console.log(`[discord] bot online as ${client.user?.tag}`);
  });
  client.on("error", (e) => console.error("[discord]", e));
  await client.login(token).catch((e) => {
    g.__discordBot = undefined;
    console.error("[discord] login failed:", (e as Error).message);
  });
}
