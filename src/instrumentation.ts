// Fail at boot, not on first request, if a production server is pointed at the emulators.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { assertSafeEnvironment } = await import("@/server/firebase-admin");
  assertSafeEnvironment(process.env);
  // The bot lives while the server does. `next dev` starts it; a production server needs DISCORD_BOT=on
  // (a serverless host cannot keep it connected).
  const token = process.env.DISCORD_BOT_TOKEN;
  if (token && (process.env.NODE_ENV !== "production" || process.env.DISCORD_BOT === "on")) {
    const { startDiscordBot } = await import("@/server/discord-bot");
    void startDiscordBot(token);
  }
}
