import { after } from "next/server";
import { verifyDiscordSignature } from "@/lib/discord-signature";
import { AUTOCOMPLETE, autocomplete, COMMAND, deliver, flagsFor, PING, runCommand, type Interaction } from "@/server/discord-interactions";

// Discord's Interactions Endpoint URL. Every request is signed; nothing is read before the signature checks out.
export const maxDuration = 30;

export async function POST(request: Request) {
  const body = await request.text();
  const key = process.env.DISCORD_PUBLIC_KEY;
  const valid = key && verifyDiscordSignature(key, request.headers.get("x-signature-ed25519") ?? "", request.headers.get("x-signature-timestamp") ?? "", body);
  if (!valid) return new Response("Invalid request signature", { status: 401 });

  const interaction = JSON.parse(body) as Interaction;
  if (interaction.type === PING) return Response.json({ type: 1 });
  // Autocomplete must be answered within 3 seconds and cannot be deferred.
  if (interaction.type === AUTOCOMPLETE) return Response.json({ type: 8, data: { choices: await autocomplete(interaction).catch(() => []) } });
  if (interaction.type !== COMMAND) return new Response(null, { status: 400 });

  // Acknowledge within 3 seconds, then do the work and edit the "thinking..." message (valid for 15 minutes).
  after(async () => deliver(interaction, await runCommand(interaction)));
  return Response.json({ type: 5, data: { flags: flagsFor(interaction) } });
}
