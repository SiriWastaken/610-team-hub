# Team Hub

Project management for FRC Team 610, the Crescent Coyotes. Kanban boards per subteam (drag cards between columns, type a title and press Enter to add a task), a timeline (Gantt) view, a team calendar with a Day view for daily agendas and robot bookings, a daily build journal, and Discord summaries, behind Google sign-in with three roles.

Built with Next.js (App Router), TypeScript, Tailwind, Firebase Auth and Firestore.

## Quick start (local, no Firebase account needed)

Requirements: Node 22.18 or later (scripts run TypeScript directly), Java 21 or later (for the Firebase emulators).

```bash
npm install
DEV_ADMIN_PASSWORD='pick-a-password' npm run setup # creates .env.local and .env.development.local
npm run dev       # starts the Auth and Firestore emulators, seeds the admin account, starts Next.js
```

Open http://localhost:3000 and sign in with the local testing account (username `admin`, the password you put in `.env.local`). It is a mentor, so every feature is available. "Continue with Google" also works locally: the Auth emulator shows a fake Google account picker.

Emulator data is saved to `.emulator-data/` when `npm run dev` exits and restored next time. The emulator UI is at http://localhost:4000.

## Roles

| Role | Can do |
| --- | --- |
| Member | View everything |
| Executive | Create, edit and delete tasks, projects, events and journal entries; build and publish daily agendas and book robots; send Discord summaries |
| Mentor | Everything executives can do, plus manage users, roles, invitations and subteams |

Nobody can join without an invitation, and nobody can change their own role. See [docs/SECURITY.md](docs/SECURITY.md).

## Daily agendas

Calendar, then Day (or click a date in Month or Week). Everyone sees a day's agenda once it is published.

- Executives and up drag on empty time to add an entry, drag an entry to move it, drag its bottom edge to change its length, and press Alt+Up or Alt+Down on a focused entry to nudge it by 15 minutes. Click an entry to edit it.
- Each robot has a lane beside the agenda showing when it is booked. A robot cannot be booked twice at overlapping times; the form warns while you choose, and the server refuses the save even if two people try at once. Back-to-back bookings (one ends at 4, the next starts at 4) are fine.
- New days start as drafts that only executives and mentors see. Publish shows the day to everyone; Unpublish hides it again.
- Add, rename and retire robots with the button at the right of the robot lanes.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Emulators, seed, and Next.js dev server |
| `npm run dev:next` | Next.js only, when emulators are already running (`npm run emulators`) |
| `npm run seed` | Create the local admin account in the running emulators |
| `npm run lint` / `npm run typecheck` | ESLint and `tsc --noEmit` |
| `npm test` | Unit tests, then integration and rules tests against throwaway emulators |
| `npm run test:unit` / `npm run test:emulator` | Either half of `npm test` |
| `npm run test:e2e` | Playwright, desktop and phone |
| `npm run build` / `npm start` | Production build and server |

## Documentation

- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md): setup details, testing, production deployment, Discord setup
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the code is organized and how a request flows
- [docs/DATABASE.md](docs/DATABASE.md): Firestore collections and fields
- [docs/SECURITY.md](docs/SECURITY.md): authentication, authorization, and the local testing account
- [AGENTS.md](AGENTS.md): conventions for AI coding agents

## Known limitations

- Production deployment, real Google OAuth and real Discord delivery have not been tested against live services yet. See the checklist in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#production-deployment).
- Pages read the whole team's data on each request. That is fine for one team (hundreds of tasks); it would need pagination for thousands.
- Live updates refresh the whole page's data, not single rows. Each server instance re-reads the watched collections when its first viewer connects.
- The journal is plain text, not rich text.
