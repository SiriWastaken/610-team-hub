import "server-only";
import type { Actor } from "@/lib/domain";
import { todayIn } from "@/lib/dates";
import { formatTaskSummary, splitForDiscord } from "@/lib/discord-format";
import { assertCan } from "@/lib/permissions";
import { col, toProject, toTask, toUser } from "../collections";
import { audit, NotFoundError } from "./common";
import { db } from "../firebase-admin";

const DISCORD_API = "https://discord.com/api/v10";

export type DiscordTarget = { kind: "bot"; channelId: string } | { kind: "webhook" } | { kind: "none" };

/** Which delivery path is available for a subteam. Never returns credentials. */
export function discordTarget(channelId: string | null): DiscordTarget {
  if (process.env.DISCORD_BOT_TOKEN && channelId) return { kind: "bot", channelId };
  if (process.env.DISCORD_WEBHOOK_URL) return { kind: "webhook" };
  return { kind: "none" };
}

export class DiscordError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DiscordError";
  }
}

/** Longest Discord `retry_after` worth waiting for; same limits as the scouting bot's REST client. */
const MAX_RETRY_WAIT_MS = 5000;

/** The Discord users and roles a message may ping. Anyone else named in the text is shown but not pinged. */
export type Ping = { users?: string[]; roles?: string[] };

/** One request with at most one retry (after a short 429 `retry_after`, a 5xx, or a network error). */
async function post(url: string, headers: Record<string, string>, content: string, fetchImpl: typeof fetch, ping: Ping = {}) {
  const request = () =>
    fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      // Never ping @everyone, and only the users and roles named in `ping`.
      body: JSON.stringify({ content, allowed_mentions: { parse: [], ...ping } }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
  let res = await request();
  const wait = !res ? 500 : res.status === 429 ? Number(res.headers.get("retry-after") ?? NaN) * 1000 : res.status >= 500 ? 500 : null;
  if (wait !== null && wait >= 0 && wait <= MAX_RETRY_WAIT_MS) {
    await new Promise((r) => setTimeout(r, wait));
    res = await request();
  }
  if (!res) throw new DiscordError("Could not reach Discord. Check the connection and try again.");
  if (!res.ok) {
    const hint =
      res.status === 401 ? "the bot token was rejected" :
      res.status === 403 ? "the bot cannot post in that channel" :
      res.status === 404 ? "the channel or webhook was not found" :
      res.status === 429 ? "Discord is rate limiting requests, try again shortly" :
      `Discord responded with ${res.status}`;
    throw new DiscordError(`Could not send to Discord: ${hint}.`);
  }
}

/** Builds the summary from Firestore, so the server, not the browser, decides what is posted. */
export async function buildSubteamSummary(subteamId: string): Promise<string> {
  const subteam = await col("subteams").doc(subteamId).get();
  if (!subteam.exists) throw new NotFoundError("Subteam");
  const [tasks, users, projects] = await Promise.all([
    col("tasks").where("subteamId", "==", subteamId).get(),
    col("users").select("displayName").get(),
    col("projects").select("name").get(),
  ]);
  return formatTaskSummary({
    subteamName: subteam.get("name"),
    tasks: tasks.docs.map(toTask),
    today: todayIn(),
    assigneeNames: Object.fromEntries(users.docs.map((d) => [d.id, toUser(d).displayName])),
    projectNames: Object.fromEntries(projects.docs.map((d) => [d.id, toProject(d).name])),
  });
}

export async function sendSubteamSummary(actor: Actor, subteamId: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  assertCan(actor.role, "discord:send", actor.admin);
  const subteam = await col("subteams").doc(subteamId).get();
  if (!subteam.exists) throw new NotFoundError("Subteam");
  const target = discordTarget(subteam.get("discordChannelId") ?? null);
  if (target.kind === "none") throw new DiscordError("Discord is not configured. Copy the summary instead.");
  const [url, headers] =
    target.kind === "bot"
      ? [`${DISCORD_API}/channels/${target.channelId}/messages`, { Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}` }]
      : [process.env.DISCORD_WEBHOOK_URL as string, {}];

  for (const part of splitForDiscord(await buildSubteamSummary(subteamId))) await post(url, headers, part, fetchImpl);

  const batch = db().batch();
  audit(batch, actor, "discord.send", "subteam", subteamId, `Sent ${subteam.get("name")} task summary to Discord`);
  await batch.commit();
}

/** Posts to a channel as the bot, split under the length limit. No-op without a bot token or channel. Throws DiscordError. */
export async function sendToChannel(channelId: string | null, text: string, ping: Ping = {}, fetchImpl: typeof fetch = fetch): Promise<void> {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token || !channelId || !text) return;
  for (const [n, part] of splitForDiscord(text).entries())
    await post(`${DISCORD_API}/channels/${channelId}/messages`, { Authorization: `Bot ${token}` }, part, fetchImpl, n === 0 ? ping : {});
}
