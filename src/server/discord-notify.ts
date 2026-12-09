import "server-only";
import { after } from "next/server";
import type { Actor, Task } from "@/lib/domain";
import { col, toUser } from "./collections";
import { db } from "./firebase-admin";
import { sendToChannel } from "./services/discord";

const clean = (title: string) => title.replace(/\*/g, "");

/** Runs once the response has gone out when there is one (a server action), else straight away. Failures are only logged. */
function later(job: () => Promise<void>) {
  const run = () => job().catch((e) => console.error("[discord]", e));
  try {
    after(run);
  } catch {
    void run();
  }
}

/** Names the people, as pings for those who linked Discord and as plain names for the rest. */
async function people(uids: string[]) {
  const found = (await db().getAll(...uids.map((id) => col("users").doc(id)))).filter((s) => s.exists).map(toUser);
  return { text: found.map((p) => (p.discordId ? `<@${p.discordId}>` : `**${p.displayName}**`)).join(", "), pings: found.flatMap((p) => p.discordId ?? []) };
}

const channelOf = async (subteamId: string) => (await col("subteams").doc(subteamId).get()).get("discordChannelId") ?? null;

/** Tells the task's subteam channel who was put on it. The person who did it is left out. */
export function discordAssigned(actor: Actor, task: Pick<Task, "title" | "subteamId">, uids: string[]) {
  const added = uids.filter((u) => u !== actor.uid);
  if (!process.env.DISCORD_BOT_TOKEN || added.length === 0) return;
  later(async () => {
    const who = await people(added);
    await sendToChannel(await channelOf(task.subteamId), `${who.text} assigned to **${clean(task.title)}**`, { users: who.pings });
  });
}

/** Tells the task's subteam channel who was @mentioned on it. Journal mentions are never posted. */
export function discordMentioned(actor: Actor, taskId: string, uids: string[]) {
  const mentioned = uids.filter((u) => u !== actor.uid);
  if (!process.env.DISCORD_BOT_TOKEN || mentioned.length === 0) return;
  later(async () => {
    const [who, task] = await Promise.all([people(mentioned), col("tasks").doc(taskId).get()]);
    if (!task.exists) return;
    await sendToChannel(
      await channelOf(task.get("subteamId")),
      `**${clean(actor.displayName)}** mentioned ${who.text} on **${clean(String(task.get("title")))}**`,
      { users: who.pings },
    );
  });
}
