import type { AuditLogEntry } from "@/lib/domain";

export interface AuditGroup {
  key: string;
  actorName: string;
  /** Newest entry first. */
  entries: AuditLogEntry[];
  summary: string;
}

const WINDOW_MS = 15 * 60_000;

/** What a run of N similar actions reads as, e.g. "deleted 5 tasks". */
const PLURALS: Record<string, (n: number) => string> = {
  "task.delete": (n) => `deleted ${n} tasks`,
  "project.delete": (n) => `deleted ${n} projects`,
  "user.delete": (n) => `deleted ${n} members`,
  "user.role": (n) => `changed ${n} roles`,
  "user.rename": (n) => `renamed ${n} members`,
  "user.disable": (n) => `removed access for ${n} members`,
  "user.enable": (n) => `restored access for ${n} members`,
  "invitation.create": (n) => `invited ${n} people`,
  "invitation.revoke": (n) => `revoked ${n} invitations`,
  "resource.create": (n) => `added ${n} resources`,
  "resource.archive": (n) => `retired ${n} resources`,
  "resource.restore": (n) => `restored ${n} resources`,
  "agenda.delete": (n) => `deleted ${n} agenda items`,
  "subteam.create": (n) => `created ${n} subteams`,
  "subteam.update": (n) => `updated ${n} subteams`,
  "subteam.delete": (n) => `deleted ${n} subteams`,
  "discord.send": (n) => `sent ${n} Discord summaries`,
};

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/**
 * Merges a person's repeated actions of one kind within 15 minutes into a single row,
 * so a bulk cleanup or a flurry of edits to one item reads as one line.
 * Input is newest first; a group sits where its newest entry is.
 */
export function groupAudit(entries: AuditLogEntry[]): AuditGroup[] {
  const groups: AuditGroup[] = [];
  const open = new Map<string, AuditGroup>();
  for (const e of entries) {
    const k = `${e.actorId}|${e.action}`;
    const g = open.get(k);
    if (g && g.entries[g.entries.length - 1].createdAt - e.createdAt <= WINDOW_MS) {
      g.entries.push(e);
      continue;
    }
    const fresh: AuditGroup = { key: e.id, actorName: e.actorName, entries: [e], summary: "" };
    open.set(k, fresh);
    groups.push(fresh);
  }
  for (const g of groups) {
    const n = g.entries.length;
    const newest = g.entries[0];
    const sameTarget = g.entries.every((e) => e.targetId === newest.targetId);
    g.summary =
      n === 1 ? lower(newest.summary) : sameTarget ? `${lower(newest.summary)} (×${n})` : (PLURALS[newest.action]?.(n) ?? `${lower(newest.summary)} (+${n - 1} similar)`);
  }
  return groups;
}
