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

**Photo and video upload (issues).** Needs only `NEXT_PUBLIC_GOOGLE_CLIENT_ID` (steps 1 to 3; the Picker API, API key and project number are not needed). The issue log then shows **Take** (opens the phone camera, photo or video) and **Upload** (Photos, or any file on a computer). Files go to Drive under the uploader's account with the `drive.file` scope and are shared as "anyone with the link can view". Optional: `NEXT_PUBLIC_GOOGLE_UPLOAD_FOLDER_ID`, the ID of a folder on a team-owned shared drive, so the files outlive anyone's school account. Untested against real Google.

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

The bot has no always-on process, so it runs on Vercel (or any host). It has three parts, all served by the Next.js app:

- **Slash commands** arrive as signed HTTP requests at `POST /api/discord/interactions` (`src/server/discord-interactions.ts`). Each is verified with `DISCORD_PUBLIC_KEY`, acknowledged within Discord's 3 seconds, then answered by editing the "thinking..." message once the work is done.
- **Posts and pings** go out through Discord's REST API with `DISCORD_BOT_TOKEN`, from the code that makes the change: a new assignee on a card and an @mention on a card are posted to the subteam's channel after the response (`src/server/discord-notify.ts`). Journal mentions are never posted.
- **Scheduled posts** come from Vercel Cron (`vercel.json`) calling `GET /api/cron/digest` (each subteam's due-soon list, pinging the subteam's role if set) and `GET /api/cron/exec-reminder` (the exec meeting nudge). Both refuse requests without `Authorization: Bearer $CRON_SECRET`, which Vercel sends when `CRON_SECRET` is set. Each posts at most once a day (the date is kept in `settings/discordBot`).

Commands: `/tasks board [subteam]` and `/tasks due [subteam]` (no link needed; the subteam defaults to the one whose channel you are in), `/link`, `/unlink`, and for linked people `/tasks mine`, `/tasks add title [subteam] [due]` and `/tasks done`. Linking: the Discord button in the sidebar (shown when the bot is configured) gives a one-time code for `/link code:ABC123`. The linked commands call the same services as the website, so they follow the same roles (`/tasks done` needs an executive, like ticking a card). Linked people are pinged in the posts above.

**Cron timing.** On Vercel's Hobby plan a cron job runs at most once a day, at some point within the hour it names ([Vercel docs](https://vercel.com/docs/cron-jobs/usage-and-pricing)). `vercel.json` runs the digest at 13:00 UTC (8 or 9 AM Toronto) and the exec reminder at 21:00 UTC (4 or 5 PM Toronto). So on Hobby the reminder's "time" setting in Admin means "not before"; the schedule decides when it posts, and "days" works as set. For exact times, move to Pro and change the exec-reminder schedule (for example `* * * * *`); the job does nothing until the day and time in Admin match.

**Setup.**
1. Developer Portal, a **separate application** for Team Hub (a bot whose Interactions Endpoint URL points at the scouting dashboard cannot also send commands here). Bot tab: copy the token, enable nothing special. General Information: copy the Application ID and the Public Key.
2. Invite the bot with the `bot` and `applications.commands` scopes, with View Channel and Send Messages in the subteam channels and the exec channel.
3. Vercel, Settings, Environment Variables: `DISCORD_BOT_TOKEN`, `DISCORD_PUBLIC_KEY`, `CRON_SECRET` (any long random string), plus the Firebase variables. Redeploy.
4. Developer Portal, General Information, **Interactions Endpoint URL**: `https://<your-domain>/api/discord/interactions`. Discord checks it when you save; it only saves once the deployed app answers with the keys above.
5. Locally, with `DISCORD_BOT_TOKEN` and `DISCORD_APP_ID` (and optionally `DISCORD_GUILD_ID` for one server, instant) in `.env.local`: `npm run discord:register`. Run it again when `src/lib/discord-commands.json` changes.
6. Team Hub, Admin: set each subteam's channel ID (and role ID), and the Discord section for the exec role, exec channel and reminder.

To try commands from a local server, expose it with a tunnel and put the tunnel URL in the Interactions Endpoint URL, with `DISCORD_PUBLIC_KEY` in `.env.local`. Without `DISCORD_PUBLIC_KEY` the endpoint refuses everything. Slash commands and cron have only been tested with mocked requests, not against Discord or Vercel.

## Journal live editing

An entry's text is a Yjs document stored as small updates in `journal/{id}/ydoc`. Browsers read and append updates directly (`firestore.rules`), signed in with a Firebase custom token from `/api/journal/[id]/session`, so **deploy the rules (step 7 above) before the app**, and production needs `FIREBASE_SERVICE_ACCOUNT_KEY` (it signs those tokens). The server seeds older entries from their Markdown `body` on first open, merges a busy entry's updates into one when it has more than 40, and keeps `body` as a Markdown copy (list, search, @mention notices) that the editor saves a few seconds after changes. `body` is never edited anywhere else. Cost: about one Firestore write per 600 ms per person typing. Undo (Ctrl/Cmd+Z) and redo (Ctrl/Cmd+Shift+Z or Ctrl+Y) only touch your own changes.

## Conventions

- Business rules and writes go in `src/server/services/`, with `assertCan` first. Server actions in `src/app/actions.ts` stay one line each.
- Shared logic that does not need Firestore goes in `src/lib/` with a unit test.
- Interface copy: sentence case, no em dashes, no emoji. Icons from `lucide-react`.
- Run `npm run lint && npm run typecheck && npm test` before committing.

The `grant-role` script (`scripts/grant-role.mts`) refuses to run against the emulator; it has been run once against the real project.
