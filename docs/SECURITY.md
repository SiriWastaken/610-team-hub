# Security

## Authentication

1. The browser signs in with Google through the Firebase Auth client SDK (in-memory persistence, nothing stored in the browser).
2. It sends the fresh ID token to `POST /api/auth/session` (same-origin check).
3. The server verifies the token, rejects it if the sign-in is more than 5 minutes old, and calls `resolveSignIn`:
   - an existing, non-disabled user is let in;
   - otherwise Google must report the email as verified, and then:
     - an open invitation for that email creates the profile with the invited role (this is how mentors without a school account get in);
     - a `@crescentschool.org` address with no invitation joins as a member (`SCHOOL_DOMAIN` in `src/server/services/users.ts`; subdomains and lookalikes do not count);
   - anyone else is refused.
4. The server sets an httpOnly, `SameSite=Lax`, 5-day `__session` cookie (`Secure` in production) from `createSessionCookie`.

Every page calls `requireUser()` and every server action calls `requireActor()`. Both verify the session cookie with the Admin SDK and load the user's role from Firestore on each request, so a role change or a disabled account takes effect on the next request (the `disabled` flag is checked on every request; disabling also revokes the user's Firebase refresh tokens). `proxy.ts` only redirects requests without a cookie to `/login`; it is a convenience, not the security check.

Signing out (`DELETE /api/auth/session`) clears the cookie in that browser. It does not invalidate a copied cookie; that cookie stays valid until it expires (5 days) or the user is disabled.

## Authorization

Roles are `member` < `executive` < `mentor`. The permission table is `src/lib/permissions.ts`:

| Permission | Minimum role |
| --- | --- |
| `comment:write`, `task:create`, `task:join` | member |
| `task:write`, `project:write`, `event:write`, `agenda:write`, `resource:manage`, `journal:write`, `discord:send` | executive |
| `subteam:manage`, `subteam:delete`, `user:manage`, `user:rename`, `invitation:manage`, `audit:read`, `comment:moderate` | mentor (and `ADMIN_EMAILS` admins, except for managing mentors) |

"Write" includes delete. Members can add cards and put themselves on a card (`joinTask`), and may assign only themselves when creating one; changing other fields or taking anyone off a card needs `task:write`. Members can comment on any card and delete their own comments; deleting someone else's needs `comment:moderate`. Attachments are links only and must be http or https, so a `javascript:` link can never be stored. The most destructive actions (deleting a subteam and its tasks, changing roles, disabling users) are mentor only. Agendas: `agenda:write` covers creating, editing, moving, deleting and publishing entries and seeing draft days; members get only published days from `listAgenda` and the rules. `resource:manage` covers adding, renaming, retiring and restoring robots. Every service function calls `assertCan(actor.role, permission)` before doing anything; the UI hides controls the user cannot use, but the server never trusts that.

Privilege rules enforced in `src/server/services/users.ts`:
- Nobody can change their own role, disable or delete themselves.
- Permanent deletion (`deleteUser`) works on members only, for mentors and admins, and needs the name retyped. It removes the profile, the Firebase Auth account and their invitation, and takes them off every card; tasks, comments and journal entries they wrote stay. A school account can sign in again and rejoin as a new member, so Remove access is the way to keep someone out.
- Roles only come from mentors (role changes, invitations), admins (invitations only), or the `grant-role` script (`scripts/grant-role.mts`) run with Admin credentials.
- Admins are the emails in the server-only `ADMIN_EMAILS` variable. They pass every permission check a mentor passes (`can(role, permission, admin)` in `src/lib/permissions.ts`), so they manage subteams, roles between member and executive, access, deletion of members, invitations and the audit log. The one exception is mentors: unless the admin is a mentor too, `assertNotManagingMentor` in `src/server/services/users.ts` refuses to promote anyone to mentor, change a mentor's role, rename, remove or delete a mentor. Admins may still invite a new mentor by email. Because of that, anyone who controls the server environment can effectively make mentors; keep the list short.
- `firestore.rules` does not know about admins (the list is a server variable). That is fine: the app never reads or writes Firestore from the browser, so the rules only matter for direct client SDK access, where admins get their role's normal read access.
- Because nobody can demote or disable themselves, the team always keeps at least one active mentor.

All writes are validated with zod schemas (`src/lib/validation.ts`). Destructive and administrative actions (task and project deletion, subteam changes, role, user and invitation changes, Discord sends) are recorded in `auditLogs` in the same batch. Routine edits are not.

## Firestore rules

The browser never writes to Firestore, and `firestore.rules` denies all client writes. Reads are limited to active users, invitations and audit logs to mentors, and agenda entries on draft days to executives and mentors. See [DATABASE.md](DATABASE.md#rules).

## The local testing account

For local development there is a username and password account (`admin` by default) with the mentor role.

- The username and password live only in `.env.local`, which is gitignored. They are never in source code and never sent to the browser.
- `npm run seed` creates the account (`admin@teamhub-dev.test`) in the **Auth emulator** only. The script refuses to run unless both emulator hosts are set.
- The sign-in route `POST /api/auth/dev-login` returns 404 unless `NODE_ENV` is not `production` **and** `FIREBASE_AUTH_EMULATOR_HOST` is set. The login form only shows the username field under the same condition. The password is checked by the emulator, not compared in app code.
- Emulator settings live in `.env.development.local`, which Next.js loads only for `next dev`, so `next build` and `next start` never see them.
- As a final guard, `src/instrumentation.ts` checks at boot whether a production server has any `FIREBASE_*_EMULATOR_HOST` set (the Admin SDK accepts unsigned tokens in emulator mode). If so, every request fails with a 500 and logs the reason, and the Admin SDK also refuses to initialize.

Verified: a production build returns 404 for the dev login route, and a production server started with an emulator host set answers 500 and logs "Firebase emulator hosts are set in a production build".

## Discord

The bot token and webhook URL are server-only environment variables. They are never sent to the browser; the preview action returns only which delivery path is configured. Messages are sent with `allowed_mentions: { parse: [] }`, so task text cannot ping `@everyone` or roles. The token is shared with the scouting bot, so anyone with Team Hub's server environment can post as that bot.

## Known gaps

- `npm audit` reports high-severity advisories in `@grpc/grpc-js` 1.9.x, nested under the `firebase` client package's Firestore module. Team Hub's browser code imports only `firebase/app` and `firebase/auth`, so that copy is not shipped or run. The server (`firebase-admin`) uses a separate, patched 1.14 copy. The warning will stay until the Firebase client SDK updates its dependency.
- There is no rate limiting on the auth endpoints beyond what Firebase applies.
- No Content Security Policy header is set yet.
- Sign-out does not revoke the session server-side (see above).
