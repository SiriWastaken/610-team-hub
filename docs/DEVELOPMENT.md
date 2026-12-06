# Development

## Local setup

Requirements: Node 22.18 or later (the scripts run `.ts` files directly), Java 21 or later (Firebase emulators), and the dependencies from `npm install` (the Firebase CLI is a dev dependency).

```bash
npm install
DEV_ADMIN_PASSWORD='pick-a-password' npm run setup
npm run dev
```

`npm run setup` writes two gitignored files and never overwrites existing ones:

| File | Loaded by | Contents |
| --- | --- | --- |
| `.env.local` | dev, build, start, seed, Playwright | `DEV_ADMIN_USERNAME`, `DEV_ADMIN_PASSWORD`; optionally Discord settings |
| `.env.development.local` | `next dev` and the seed script only | Emulator hosts and the `demo-teamhub` project config |

`npm run dev` starts the Auth (9099) and Firestore (8080) emulators with the UI on 4000, imports `.emulator-data/` if present, seeds the admin account, and runs `next dev` on 3000. Data is exported back on exit. Delete `.emulator-data/` for a clean slate.

To see the app with content, `npm run seed:demo` adds fake people, projects, tasks, events and journal entries to the running emulator (dates relative to today). `npm run seed:demo:wipe` removes only those documents; they are marked `demo: true`. Both refuse to run without the emulator host set.

Sign in at http://localhost:3000 with the admin username and password, or click "Continue with Google" and add a fake account in the emulator popup. A fake Google account only gets in if a mentor invited its email first (Admin page).

## Testing

| Command | Scope | Notes |
| --- | --- | --- |
| `npm run test:unit` | `tests/unit` | Pure logic: permissions, validation, dates, Gantt, calendar, overview, Discord formatting, the production env guard |
| `npm run test:emulator` | `tests/integration`, `tests/rules` | Services and Firestore rules against throwaway emulators (`firebase.e2e.json` ports, project `demo-teamhub-test`) |
| `npm run test:e2e` | `tests/e2e` | Playwright on desktop Chromium and an iPhone 13 profile. Starts its own emulators (9199/8180) and Next.js on 3100, so it runs alongside `npm run dev`. Needs `.env.local`. |

`npm test` runs `test:unit` then `test:emulator`. The test ports differ from the dev ports on purpose, so tests never touch your local data.

## Production deployment

Not yet done or tested against real services. Steps:

1. **Firebase project.** Create one at console.firebase.google.com. Enable Firestore (Native mode) and Authentication.
2. **Google sign-in.** Authentication, Sign-in method, enable Google. Under Settings, Authorized domains, add your production domain.
3. **Web app config.** Project settings, Your apps, add a Web app. Copy its values into `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID`. These are public identifiers, not secrets.
4. **Server credentials.** Set `GCLOUD_PROJECT` to the project ID. On Google Cloud (Cloud Run, App Hosting) the default service account works with no key. Elsewhere (Vercel, a VPS), create a service account key (Project settings, Service accounts) and put the JSON on one line in `FIREBASE_SERVICE_ACCOUNT_KEY`. Keep it secret.
5. **Rules.** `npx firebase deploy --only firestore:rules,firestore:indexes --project <project-id>`
6. **Host.** Any Node host that runs `npm run build && npm start`. Set the variables above in the host's environment, not in a committed file. Do **not** set any `FIREBASE_*_EMULATOR_HOST`: if one is present, every request fails with a 500 and the log says why. `DEV_ADMIN_*` is ignored in production and can be left unset.
7. **First mentor.** With the service account available locally:
   ```bash
   FIREBASE_SERVICE_ACCOUNT_KEY='...' GCLOUD_PROJECT=<project-id> node scripts/grant-mentor.ts you@example.com
   ```
   Then sign in with that Google account. From the Admin page, that mentor invites everyone else and creates subteams.

## Discord

Without configuration the Discord button opens a preview with Copy. To send directly, set one or both on the server:

- `DISCORD_BOT_TOKEN`: a bot token. The bot needs View Channel and Send Messages in each subteam's channel. Put each channel's ID on the subteam (Admin, Subteams; enable Developer Mode in Discord, right-click the channel, Copy Channel ID). Used when the subteam has a channel ID.
- `DISCORD_WEBHOOK_URL`: a channel webhook (channel settings, Integrations, Webhooks). Used for subteams without a channel ID, or when no bot token is set.

The summary lists the subteam's open tasks grouped as overdue, due in the next 7 days, later, and no due date, with due dates, status and assignees, split into 2000-character messages. Only executives and mentors can send.

### Using the scouting bot

Team Hub posts the same way the scouting bot posts its alerts (`api/scouting_api/discord/rest.py` in 610-scouting-web-2027): `POST /channels/{id}/messages` with `Authorization: Bot <token>`, one retry after a short rate limit or server error. So the same bot works with no changes on either side:

1. Copy `DISCORD_BOT_TOKEN` from the scouting project's production environment (Vercel) into Team Hub's server environment. Do not reset the token in the Developer Portal, or the scouting bot breaks until its variable is updated too.
2. The bot was invited with View Channel and Send Messages. Make sure it can see each subteam channel (channel permissions, add the bot or its role).
3. Put each channel ID on its subteam in Team Hub (Admin, Subteams).

Team Hub needs only the token. It does not use the scouting bot's interactions endpoint, public key, slash commands or tick secret, and it does not change the bot's registration. Slash commands for Team Hub (for example `/tasks`) would need a route in the scouting dashboard and are not built.

Delivery has only been tested with a mocked Discord API.

## Conventions

- Business rules and writes go in `src/server/services/`, with `assertCan` first. Server actions in `src/app/actions.ts` stay one line each.
- Shared logic that does not need Firestore goes in `src/lib/` with a unit test.
- Interface copy: sentence case, no em dashes, no emoji. Icons from `lucide-react`.
- Run `npm run lint && npm run typecheck && npm test` before committing.

The `grant-mentor` script has been tested against the Firestore emulator, not a real project.
