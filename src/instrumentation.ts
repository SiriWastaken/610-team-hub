// Fail at boot, not on first request, if a production server is pointed at the emulators.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { assertSafeEnvironment } = await import("@/server/firebase-admin");
  assertSafeEnvironment(process.env);
  // The bot lives while the server does, in dev and under `next start`. A serverless host (Vercel) cannot keep
  // it connected, and DISCORD_BOT=off turns it off anywhere.
  const token = process.env.DISCORD_BOT_TOKEN;
  if (token && !process.env.VERCEL && process.env.DISCORD_BOT !== "off") {
    const { startDiscordBot } = await import("@/server/discord-bot");
    void startDiscordBot(token);
  }
}
}
