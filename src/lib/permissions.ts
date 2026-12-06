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
  "task:write": "executive",
  "project:write": "executive",
  "event:write": "executive",
  "journal:write": "executive",
  "discord:send": "executive",
  "subteam:manage": "mentor",
  "subteam:delete": "mentor",
  "user:manage": "mentor",
  "user:rename": "mentor",
  "invitation:manage": "mentor",
  "audit:read": "mentor",
} as const satisfies Record<string, Role>;

export type Permission = keyof typeof REQUIRED_ROLE;

/**
 * Accounts listed in ADMIN_EMAILS get these on top of their role: the Admin page, invitations (any role,
 * mentor included) and renaming. Nothing else; role changes and removing access stay with mentors.
 */
const ADMIN_EXTRAS: readonly Permission[] = ["invitation:manage", "user:rename"];

export function can(role: Role, permission: Permission, admin = false): boolean {
  return RANK[role] >= RANK[REQUIRED_ROLE[permission]] || (admin && ADMIN_EXTRAS.includes(permission));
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
