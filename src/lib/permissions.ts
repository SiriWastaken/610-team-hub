import type { Role } from "./domain";

/**
 * Single source of truth for who may do what. Server services call `assertCan`;
 * the UI calls `can` only to decide what to show. Hiding a button is never the security boundary.
 */
const RANK: Record<Role, number> = { member: 0, executive: 1, mentor: 2 };

const REQUIRED_ROLE = {
  "comment:write": "member",
  "comment:moderate": "mentor",
  // Members add cards and put themselves on them; changing or removing anything else needs task:write.
  "task:create": "member",
  "task:join": "member",
  // Anyone can rearrange timeline rows; it moves no dates and changes nothing else on the card.
  "task:arrange": "member",
  "task:write": "executive",
  "project:write": "executive",
  "event:write": "executive",
  // Create, edit, move, delete and publish agenda entries, and see draft agendas.
  "agenda:write": "executive",
  // Add, rename and retire robots and other bookable resources.
  "resource:manage": "executive",
  "journal:write": "executive",
  "discord:send": "executive",
  // Season phases: executives can add and edit the named stretches shown on the timeline.
  "phase:manage": "executive",
  "settings:manage": "mentor",
  "subteam:manage": "mentor",
  "subteam:delete": "mentor",
  "user:manage": "mentor",
  "user:rename": "mentor",
  "invitation:manage": "mentor",
  "audit:read": "mentor",
  "feedback:manage": "mentor",
} as const satisfies Record<string, Role>;

export type Permission = keyof typeof REQUIRED_ROLE;

/**
 * Accounts listed in ADMIN_EMAILS can do everything a mentor can, except manage mentors: services in
 * src/server/services/users.ts refuse to let an admin who is not a mentor promote to, demote, remove or
 * delete a mentor.
 */
export function can(role: Role, permission: Permission, admin = false): boolean {
  return RANK[admin ? "mentor" : role] >= RANK[REQUIRED_ROLE[permission]];
}

/** Whether someone can see something restricted to `minRole` and up. */
export function canSee(role: Role, minRole: Role, admin = false): boolean {
  return RANK[admin ? "mentor" : role] >= RANK[minRole];
}

export class ForbiddenError extends Error {
  constructor(message = "You do not have permission to do that.") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export function assertCan(role: Role, permission: Permission, admin = false): void {
  if (!can(role, permission, admin)) throw new ForbiddenError();
}
