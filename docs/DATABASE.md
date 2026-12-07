# Database

Firestore, accessed only through the Admin SDK on the server. Types live in `src/lib/domain.ts`; document mappers in `src/server/collections.ts`. No composite indexes are needed (`firestore.indexes.json` is empty) because queries filter on single fields and sort in memory.

Conventions: `createdAt`, `updatedAt`, `completedAt`, `acceptedAt`, `lastLoginAt` are Firestore Timestamps (converted to epoch ms when read). Calendar dates are `YYYY-MM-DD` strings in America/Toronto.

## Collections

### `users/{uid}`
Firebase Auth UID as the document ID.

| Field | Type | Notes |
| --- | --- | --- |
| email | string | lowercase |
| displayName | string | from Google |
| photoURL | string or null | |
| role | `member` \| `executive` \| `mentor` | |
| disabled | boolean | disabled users cannot sign in or load pages |
| createdAt, lastLoginAt | timestamp | |

### `invitations/{email}`
Document ID is the lowercased email. Sign-in creates the user profile from the invitation and sets `acceptedAt`.

| Field | Type |
| --- | --- |
| email | string |
| role | role |
| invitedBy | uid |
| createdAt, acceptedAt | timestamp |

### `subteams/{id}`
| Field | Type | Notes |
| --- | --- | --- |
| name, description | string | |
| color | `green` \| `blue` \| `amber` \| `violet` \| `rose` \| `teal` \| `orange` \| `slate` | maps to `--sub-*` CSS variables |
| discordChannelId | string or null | Discord channel for bot delivery |
| order | number | sidebar order |

Deleting a subteam (mentor only, requires typing its name) deletes its tasks.

### `projects/{id}`
`name`, `description`, `subteamId` (or null for team-wide), `archived`, `createdBy`. Deleting a project keeps its tasks and clears their `projectId`.

### `tasks/{id}`
| Field | Type | Notes |
| --- | --- | --- |
| title, description | string | |
| subteamId | string | required |
| status | `not_started` \| `in_progress` \| `blocked` \| `completed` | `completedAt` set when completed |
| priority | `low` \| `medium` \| `high` \| `urgent` | |
| startDate, dueDate | date string or null | start must not be after due |
| projectId | string or null | |
| assigneeIds | string[] | members on the card (at most 10, must exist). Older documents with a single `assigneeId` are read as a one-item list and converted on their next member change |
| order | number | position in its board column; new cards get `Date.now()`, inserts take the midpoint of their neighbours |
| attachments | `{ id, url, title, kind, addedBy, addedAt }[]` | links only (http or https, at most 20); `kind` is `drive` for drive.google.com and docs.google.com |
| checklists | `{ id, title, items: { id, text, done }[] }[]` | at most 10 lists of 100 items; changed one operation at a time in a transaction (add, rename, tick, edit, delete), so two people ticking items never undo each other. Executives and mentors shape lists; members can tick items. Missing on older tasks, read as none |
| commentCount | number | kept in step with the `comments` subcollection, so open cards refresh when someone comments |
| dependsOn | string[] | task IDs (at most 20, must exist); a task cannot depend on itself; drawn as arrows on the timeline |
| createdBy, updatedBy | uid | |

Edits save only the fields that changed, inside a transaction, and the merged task is validated as a whole. Two people editing different fields of the same card never overwrite each other.

### `tasks/{id}/comments/{id}`
`authorId`, `body` (plain text, at most 5000 characters), `createdAt`. Any active user can comment; the author or a mentor can delete. Deleting a task deletes its comments.

### `events/{id}`
`title`, `description`, `type` (`competition`, `meeting`, `build`, `outreach`, `other`), `startDate`, `endDate`, `startTime` (`HH:MM` or null for all day), `location`, `subteamId` (or null for team-wide), `createdBy`.

### `journal/{id}`
`date`, `title`, `body` (Markdown), `folder` ("" when none, at most 60 characters), `visibleTo` (`member` for everyone, `executive` for executives and mentors, `mentor` for mentors only; missing means everyone), `authorId`, `updatedBy`. Entries above a person's role are left out of every query and rejected by the rules. Saves merge with other people's edits on the server, line by line.

### `notifications/{id}`
An @mention of a person. `uid` (who was mentioned), `kind` (`journal` or `task`; older documents have none and are journal), `entryId` and `entryTitle` for a journal entry, or `taskId` and `taskTitle` for a card, `byName`, `read`, `createdAt`. Written by the server in the same transaction as the save that mentions them: a journal entry or card description tells only people newly mentioned, a comment tells everyone it mentions. The writer, disabled accounts, and people who cannot read the journal entry are never told. Opening the entry or card marks them read, and so does "Mark all read" in the bell. A deleted task or entry, or one restricted since, drops out of the list. Readable by the mentioned person only.

### `auditLogs/{id}`
Written in the same batch as the change it records, for destructive and administrative actions: task and project deletion, subteam changes, role, user and invitation changes, and Discord sends. `action` (for example `task.delete`, `user.role`), `actorId`, `actorName`, `targetType`, `targetId`, `summary`, `createdAt`. Readable by mentors only.

### `settings/app`
Created by the seed script. Reserved for team-wide settings.

## Rules

`firestore.rules` denies all client writes. Active users can read `users`, `subteams`, `projects`, `tasks`, `events` and `settings`, and the `journal` entries shared with their role; comments have no client access at all, they are read through the server; each person can read their own `notifications`; mentors can also read `invitations` and `auditLogs`. The app itself does not rely on these rules (the Admin SDK bypasses them); they protect the data if someone uses the Firebase client SDK directly. Covered by `tests/rules/`.
