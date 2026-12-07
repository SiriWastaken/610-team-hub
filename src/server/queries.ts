import "server-only";
import { cache } from "react";
import { addDays, todayIn } from "@/lib/dates";
import type { Actor, DateString, Task } from "@/lib/domain";
import { assertCan, canSee } from "@/lib/permissions";
import {
  col,
  toAudit,
  toEvent,
  toInvitation,
  toJournal,
  toMention,
  toProject,
  toSubteam,
  toTask,
  toUser,
} from "./collections";
import { db } from "./firebase-admin";

// Every query takes the Actor so callers cannot forget to authenticate first.
// React `cache` dedupes identical reads within one request (layout + page share them).

/** Team-wide timeline options. The critical path shows unless an executive turned it off. */
export const getTimelineSettings = cache(async (_actor: Actor) => {
  const snap = await col("settings").doc("timeline").get();
  return { criticalPath: snap.get("criticalPath") !== false };
});

export const listSubteams = cache(async (_actor: Actor) => {
  const snap = await col("subteams").orderBy("order").get();
  return snap.docs.map(toSubteam);
});

export const getSubteam = cache(async (_actor: Actor, id: string) => {
  const snap = await col("subteams").doc(id).get();
  return snap.exists ? toSubteam(snap) : null;
});

export const listUsers = cache(async (_actor: Actor) => {
  const snap = await col("users").orderBy("displayName").get();
  return snap.docs.map(toUser);
});

export const listProjects = cache(async (_actor: Actor) => {
  const snap = await col("projects").orderBy("name").get();
  return snap.docs.map(toProject);
});

export const listTasksForSubteam = cache(async (_actor: Actor, subteamId: string) => {
  const snap = await col("tasks").where("subteamId", "==", subteamId).get();
  return snap.docs.map(toTask);
});

/**
 * All tasks. The team has hundreds of tasks per season, not millions, so one indexed read is cheaper
 * than many partial queries. ponytail: paginate or archive completed tasks if this passes ~5k docs.
 */
export const listAllTasks = cache(async (_actor: Actor) => {
  const snap = await col("tasks").get();
  return snap.docs.map(toTask);
});

export const getTask = cache(async (_actor: Actor, id: string) => {
  const snap = await col("tasks").doc(id).get();
  return snap.exists ? toTask(snap) : null;
});

/** Events overlapping [from, to]. Firestore allows one range field, so filter endDate in memory. */
export const listEvents = cache(async (_actor: Actor, from: DateString, to: DateString) => {
  const snap = await col("events").where("startDate", "<=", to).orderBy("startDate").get();
  return snap.docs.map(toEvent).filter((e) => e.endDate >= from);
});

export const listUpcomingEvents = cache(async (actor: Actor, days: number) => {
  const today = todayIn();
  return listEvents(actor, today, addDays(today, days));
});

/** Only entries this person may see. Entries restricted above their role do not exist for them. */
export const listJournalEntries = cache(async (actor: Actor) => {
  const snap = await col("journal").orderBy("date", "desc").select("date", "title", "folder", "visibleTo", "updatedAt").get();
  return snap.docs.map(toJournal).filter((e) => canSee(actor.role, e.visibleTo, actor.admin));
});

export const getJournalEntry = cache(async (actor: Actor, id: string) => {
  const snap = await col("journal").doc(id).get();
  const entry = snap.exists ? toJournal(snap) : null;
  return entry && canSee(actor.role, entry.visibleTo, actor.admin) ? entry : null;
});

/** This person's unread mentions, newest first. */
export const listMentions = cache(async (actor: Actor) => {
  // ponytail: filtered and sorted here to avoid a composite index; fine while unread counts stay small.
  const snap = await col("notifications").where("uid", "==", actor.uid).where("read", "==", false).limit(50).get();
  const mentions = snap.docs.map(toMention);
  if (mentions.length === 0) return [];
  // ponytail: up to 50 unread are read before this filter; mentions in hidden entries could crowd out visible ones.
  // An entry deleted or restricted since then, or a deleted task, drops out.
  const refs = [...new Map(mentions.map((m) => [`${m.kind}/${m.targetId}`, col(m.kind === "task" ? "tasks" : "journal").doc(m.targetId)])).values()];
  const docs = await db().getAll(...refs);
  const visible = new Set(
    docs
      .filter((d) => d.exists && (d.ref.parent.id === "tasks" || canSee(actor.role, toJournal(d).visibleTo, actor.admin)))
      .map((d) => `${d.ref.parent.id === "tasks" ? "task" : "journal"}/${d.id}`),
  );
  return mentions.filter((m) => visible.has(`${m.kind}/${m.targetId}`)).sort((a, b) => b.createdAt - a.createdAt);
});

export async function listInvitations(actor: Actor) {
  assertCan(actor.role, "invitation:manage", actor.admin);
  const snap = await col("invitations").orderBy("createdAt", "desc").get();
  return snap.docs.map(toInvitation);
}

export async function listAuditLog(actor: Actor, limit = 100) {
  assertCan(actor.role, "audit:read", actor.admin);
  const snap = await col("auditLogs").orderBy("createdAt", "desc").limit(limit).get();
  return snap.docs.map(toAudit);
}

export function isOpen(t: Task): boolean {
  return t.status !== "completed";
}
