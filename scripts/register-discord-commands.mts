// Registers Team Hub's slash commands with Discord. Run once, and again whenever src/lib/discord-commands.json changes:
//   npm run discord:register
// Needs DISCORD_BOT_TOKEN and DISCORD_APP_ID (the Application ID, General Information page) in .env.local.
// With DISCORD_GUILD_ID (a server's ID) the commands appear in that server at once; without it they are global.
// Each command is created by name, so commands another bot registered under the same application are left alone.
import commands from "../src/lib/discord-commands.json" with { type: "json" };

const { DISCORD_BOT_TOKEN: token, DISCORD_APP_ID: app, DISCORD_GUILD_ID: guild } = process.env;
if (!token || !app) {
  console.error("register-discord-commands: set DISCORD_BOT_TOKEN and DISCORD_APP_ID in .env.local.");
  process.exit(1);
}
const url = `https://discord.com/api/v10/applications/${app}${guild ? `/guilds/${guild}` : ""}/commands`;
for (const command of commands) {
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
  });
  if (!res.ok) {
    console.error(`register-discord-commands: /${command.name} failed with ${res.status}: ${await res.text()}`);
    process.exit(1);
  }
  console.log(`Registered /${command.name}${guild ? ` in server ${guild}` : " globally"}.`);
}
