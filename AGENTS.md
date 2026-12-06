<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# Team Hub

Node 22.18 or later. Read [README.md](README.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) first.

## Rules

- Never write to Firestore from the browser. Add a service function in `src/server/services/` that validates with zod (`src/lib/validation.ts`) and calls `assertCan` before any read or write, then a one-line server action in `src/app/actions.ts` wrapped in `runAction`.
- Pages and layouts call `requireUser()`; never rely on `proxy.ts` for security.
- Never weaken the local testing account guards: `isEmulatorMode()`, `assertSafeEnvironment`, the env file split, and the seed script's emulator check. Never hardcode or log credentials.
- Dates are `YYYY-MM-DD` strings; use helpers in `src/lib/dates.ts`, not `new Date(string)` math in local time.
- Keep view logic pure in `src/lib/` and unit test it. No fake or placeholder data in the UI.
- Interface copy: sentence case, no em dashes, no emoji. Use the theme tokens in `globals.css` (`bg-surface`, `text-fg-2`, `border-line`, `accent`) instead of raw colors.

## Checks

```bash
npm run lint && npm run typecheck && npm test
npm run test:emulator   # services and Firestore rules
npm run test:e2e        # Playwright; needs .env.local
```

Update `tests/rules/` when changing `firestore.rules`, and `docs/DATABASE.md` when changing a collection.
