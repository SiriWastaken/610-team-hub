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

To see the app with content, `npm run seed:demo` adds fake people, projects, tasks, events, journal entries, robots and two days of agenda (today published, tomorrow a draft) to the running emulator (dates relative to today). `npm run seed:demo:wipe` removes only those documents; they are marked `demo: true`. Both refuse to run without the emulator host set.

Sign in at http://localhost:3000 with the admin username and password, or click "Continue with Google" and add a fake account in the emulator popup. A fake Google account only gets in if a mentor invited its email first (Admin page).

## Testing

| Command | Scope | Notes |
| --- | --- | --- |
| `npm run test:unit` | `tests/unit` | Pure logic: permissions, validation, dates, Gantt, calendar, agenda conflicts, time boundaries and day layout, overview, Discord formatting, the production env guard |
| `npm run test:emulator` | `tests/integration`, `tests/rules` | Services and Firestore rules against throwaway emulators (`firebase.e2e.json` ports, project `demo-teamhub-test`), including simultaneous robot bookings |
| `npm run test:e2e` | `tests/e2e` | Playwright on desktop Chromium and an iPhone 13 profile. Starts its own emulators (9199/8180) and Next.js on 3100, so it runs alongside `npm run dev`. Needs `.env.local`. |

`npm test` runs `test:unit` then `test:emulator`. The test ports differ from the dev ports on purpose, so tests never touch your local data.

## Production deployment

Not yet done or tested against real services. Use a Google account the team keeps after you graduate: a team Gmail that mentors also hold is best, a personal account is fine. Do not use a crescentschool.org account; it is deleted at graduation and the project goes with it. Add a mentor as a second Owner (step 2) either way.

1. **Firebase project.** Signed in with that account, open console.firebase.google.com, Create a project (Google Analytics is not needed). The free Spark plan is enough for Firestore and sign-in.
2. **Second owner.** Project settings, Users and permissions, Add member, a mentor's email, role Owner.
3. **Firestore.** Build, Firestore Database, Create database, production mode, a region near Toronto (for example `northamerica-northeast2`). The region cannot be changed later.
4. **Google sign-in.** Build, Authentication, Get started, Sign-in method, Google, Enable, pick the support email, Save. Under Settings, Authorized domains, add your production domain once you have one. Sharing a local build through a VS Code dev tunnel works too: add the tunnel's `devtunnels.ms` host there. The tunnel rewrites `Origin` and `Host` to `localhost`, which the sign-in route and `next.config.ts` allow for, so keep the default port 3000 or start with `PORT` set. Who may sign in is decided by Team Hub, not by Firebase: verified `@crescentschool.org` accounts join as members, and anyone else (a mentor's personal Gmail) needs an invitation from a mentor in Admin.
5. **Web app config.** Project settings, General, Your apps, the `</>` icon, register a Web app (no Firebase Hosting needed). Copy `apiKey`, `authDomain`, `projectId` and `appId` into `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID`. These are public identifiers, not secrets.
6. **Server credentials.** Set `GCLOUD_PROJECT` to the project ID. On Google Cloud (Cloud Run, App Hosting) the default service account works with no key. Elsewhere (Vercel, a VPS), Project settings, Service accounts, Generate new private key, and put the JSON on one line in `FIREBASE_SERVICE_ACCOUNT_KEY`. Keep it secret; never commit it.
7. **Rules.** `npx firebase deploy --only firestore:rules,firestore:indexes --project <project-id>`
8. **Host.** Any Node host that runs `npm run build && npm start`. Set the variables above in the host's environment, not in a committed file. Do **not** set any `FIREBASE_*_EMULATOR_HOST`: if one is present, every request fails with a 500 and the log says why. `DEV_ADMIN_*` is ignored in production and can be left unset.
9. **First roles.** With `GCLOUD_PROJECT` and `FIREBASE_SERVICE_ACCOUNT_KEY` in `.env.local` (or the environment), set roles before or after people sign in:
   ```bash
   node scripts/grant-role.mts you@crescentschool.org executive
   node scripts/grant-role.mts a.mentor@gmail.com mentor
   ```
   It prints `Done: ...` on success and `grant-role: ...` with the reason on failure.
   The role is `member`, `executive` or `mentor` (default `mentor`). Someone has to be a mentor: only mentors change roles, remove access and manage subteams.
10. **Admins (optional).** `ADMIN_EMAILS` in the host's environment, comma-separated, for example `ADMIN_EMAILS=you@crescentschool.org`. Admins keep their own role on their profile but can do everything a mentor can in the app (subteams, roles between member and executive, removing and deleting members, invitations including mentors, renaming, the audit log), except manage mentors: they cannot promote to mentor or change, rename, remove or delete a mentor. A listed email can always sign in, even without a school account or invitation. Changing the list needs a redeploy or restart. Locally, put it in `.env.local`.

## Google Drive picker

Optional. Without these keys the card still takes pasted Drive links. Everything happens in the Google Cloud project that Firebase created (console.cloud.google.com, pick the same project):

1. **Turn on the APIs.** APIs and Services, Library: enable **Google Picker API** and **Google Drive API**.
2. **OAuth consent screen.** APIs and Services, OAuth consent screen (Google Auth Platform). Firebase may already have set one up for sign-in. Audience **External**, add the scope `.../auth/drive.file`, and publish the app. `drive.file` lets Team Hub see only the files someone picks, and Google does not require a security review for it.
3. **OAuth client.** APIs and Services, Credentials. Open **Web client (auto created by Google Service)**, the one Firebase sign-in uses. Under Authorized JavaScript origins add your production URL and `http://localhost:3000`. Its client ID goes in `NEXT_PUBLIC_GOOGLE_CLIENT_ID`.
4. **API key.** Credentials, Create credentials, API key. Restrict it: Application restrictions, Websites, your production URL and `http://localhost:3000/*`; API restrictions, Google Picker API only. It goes in `NEXT_PUBLIC_GOOGLE_API_KEY`.
5. **Project number.** Firebase Project settings, General, Project number. It goes in `NEXT_PUBLIC_GOOGLE_APP_ID`.

All three are public values (they reach the browser). With them set, cards get a **Google Drive** button next to **Link**. Picking opens Google's chooser, with a tab for My Drive and one for the team's shared drives; the chosen files are attached as Drive links. Shared drive files appear for anyone who is a member of that shared drive in Google. Untested against real Google: it needs these keys.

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

Team Hub needs only the token. It does not use the scouting bot's interactions endpoint, public key, slash commands or tick secret, and it does not change the bot's registration. Slash commands are served by the bot below, not by the scouting dashboard.

### The bot

With `DISCORD_BOT_TOKEN` set, the server connects the bot to Discord's gateway when it starts (`src/server/discord-bot.ts`, started from `src/instrumentation.ts`), so `npm run dev` and `npm start` bring it up and stopping the server takes it down. It needs a long-running server, so it does not start on Vercel; `DISCORD_BOT=off` disables it anywhere. Never run two servers with the same token against the same Firestore, or each post is sent twice.

- `/tasks board [subteam]` and `/tasks due [subteam]`: the open-task summary, and overdue plus due today or tomorrow. The subteam defaults to the one whose channel you are in. No link needed.
- **Linking.** The Discord button in the sidebar (shown when a bot token is set) gives a one-time code; `/link code:ABC123` in Discord ties that account to the person (`users.discordId`). `/unlink` or the same button undoes it. A linked person can use `/tasks mine`, `/tasks add title [subteam] [due]` and `/tasks done`, which call the same services as the website and so follow the same roles (for example `/tasks done` needs an executive, like ticking a card). The bot pings linked people for assignments and card mentions.
- Posts to each subteam's channel: a new assignee on a card, an @mention on a card (journal mentions are never posted), and at 8 AM Toronto time a due-soon list that pings the subteam's role if one is set on the subteam (once a day; dates are kept in `settings/discordBot`).
- **Exec reminder.** Admin, Discord: an exec role ID, an exec channel ID, and a reminder with days, a time, a message and an agenda link. On those days at that time the bot posts the role ping, the next calendar meeting whose title contains the keyword, the message and the link, once a day (and not more than 3 hours late after a restart).

**Use a separate bot application for this.** If the scouting bot has an Interactions Endpoint URL set in the Developer Portal, Discord sends slash commands there and never to the gateway, so `/tasks` would fail. The bot only creates its own `/tasks` command, so it will not remove the scouting bot's commands. In dev the data comes from the emulator, so channel IDs must be set on its subteams too.

Delivery has only been tested with a mocked Discord API; the bot has not been run against Discord.

## Conventions

- Business rules and writes go in `src/server/services/`, with `assertCan` first. Server actions in `src/app/actions.ts` stay one line each.
- Shared logic that does not need Firestore goes in `src/lib/` with a unit test.
- Interface copy: sentence case, no em dashes, no emoji. Icons from `lucide-react`.
- Run `npm run lint && npm run typecheck && npm test` before committing.

The `grant-role` script (`scripts/grant-role.mts`) refuses to run against the emulator; it has been run once against the real project.
