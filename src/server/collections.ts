import "server-only";
import { Timestamp, type DocumentData, type DocumentSnapshot } from "firebase-admin/firestore";
import type {
  AgendaDay,
  AgendaItem,
  AuditLogEntry,
  DiscordSettings,
  Invitation,
  JournalEntry,
  Mention,
  Phase,
  Project,
  Resource,
  Subteam,
  Task,
  TeamEvent,
  UserProfile,
} from "@/lib/domain";
import { AGENDA_CATEGORIES, RESOURCE_KINDS, ROLES } from "@/lib/domain";
import { db } from "./firebase-admin";

export const COLLECTIONS = {
  users: "users",
  subteams: "subteams",
  projects: "projects",
  tasks: "tasks",
  events: "events",
  journal: "journal",
  invitations: "invitations",
  auditLogs: "auditLogs",
  notifications: "notifications",
  settings: "settings",
  discordLinks: "discordLinks",
  resources: "resources",
  agendas: "agendas",
  agendaItems: "agendaItems",
  issues: "issues",
  feedback: "feedback",
} as const;

export const col = (name: keyof typeof COLLECTIONS) => db().collection(COLLECTIONS[name]);

function ms(value: unknown): number {
  return value instanceof Timestamp ? value.toMillis() : 0;
}
function msOrNull(value: unknown): number | null {
  return value instanceof Timestamp ? value.toMillis() : null;
}
const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : fallback);
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

type Snap = DocumentSnapshot<DocumentData>;

export function toUser(s: Snap): UserProfile {
  const d = s.data() ?? {};
  return {
    uid: s.id,
    email: str(d.email),
    displayName: str(d.displayName, "Unnamed"),
    photoURL: strOrNull(d.photoURL),
    role: d.role,
    disabled: d.disabled === true,
    createdAt: ms(d.createdAt),
    lastLoginAt: msOrNull(d.lastLoginAt),
    discordId: strOrNull(d.discordId),
  };
}

export function toSubteam(s: Snap): Subteam {
  const d = s.data() ?? {};
  return {
    id: s.id,
    name: str(d.name),
    description: str(d.description),
    color: d.color ?? "slate",
    discordChannelId: strOrNull(d.discordChannelId),
    discordRoleId: strOrNull(d.discordRoleId),
    order: typeof d.order === "number" ? d.order : 0,
    createdAt: ms(d.createdAt),
    updatedAt: ms(d.updatedAt),
  };
}

export const DEFAULT_DISCORD: DiscordSettings = {
  execRoleId: null,
  execChannelId: null,
  reminder: { enabled: false, days: [], time: "16:00", message: "Please fill out the agenda before the meeting.", agendaUrl: "", keyword: "exec" },
};

/** `settings/app.discord`, with defaults for anything not saved yet. */
export function toDiscordSettings(value: unknown): DiscordSettings {
  const d = (value ?? {}) as Partial<DiscordSettings>;
  const r: Partial<DiscordSettings["reminder"]> = d.reminder ?? {};
  const base = DEFAULT_DISCORD.reminder;
  return {
    execRoleId: strOrNull(d.execRoleId),
    execChannelId: strOrNull(d.execChannelId),
    reminder: {
      enabled: r.enabled === true,
      days: Array.isArray(r.days) ? r.days.filter((n): n is number => Number.isInteger(n) && n >= 0 && n <= 6) : base.days,
      time: str(r.time, base.time),
      message: str(r.message, base.message),
      agendaUrl: str(r.agendaUrl),
      keyword: str(r.keyword, base.keyword),
    },
  };
}

/** `settings/app.phases`, earliest first. Anything malformed is dropped rather than breaking every page. */
export function toPhases(value: unknown): Phase[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((p) => p && typeof p.id === "string" && typeof p.name === "string" && typeof p.startDate === "string" && typeof p.endDate === "string")
    .map((p) => ({ id: p.id, name: p.name, startDate: p.startDate, endDate: p.endDate, color: p.color ?? "slate" }))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
}

export function toProject(s: Snap): Project {
  const d = s.data() ?? {};
  return {
    id: s.id,
    name: str(d.name),
    description: str(d.description),
    subteamId: strOrNull(d.subteamId),
    archived: d.archived === true,
    createdBy: str(d.createdBy),
    createdAt: ms(d.createdAt),
    updatedAt: ms(d.updatedAt),
  };
}

export function toTask(s: Snap): Task {
  const d = s.data() ?? {};
  return {
    id: s.id,
    title: str(d.title),
    description: str(d.description),
    subteamId: str(d.subteamId),
    status: d.status,
    priority: d.priority,
    startDate: strOrNull(d.startDate),
    dueDate: strOrNull(d.dueDate),
    projectId: strOrNull(d.projectId),
    // Older tasks stored a single assigneeId.
    assigneeIds: Array.isArray(d.assigneeIds)
      ? d.assigneeIds.filter((x): x is string => typeof x === "string")
      : typeof d.assigneeId === "string" && d.assigneeId
        ? [d.assigneeId]
        : [],
    attachments: Array.isArray(d.attachments)
      ? d.attachments.map((a: Record<string, unknown>) => ({
          id: str(a.id),
          url: str(a.url),
          title: str(a.title),
          kind: a.kind === "drive" ? ("drive" as const) : ("link" as const),
          addedBy: str(a.addedBy),
          addedAt: typeof a.addedAt === "number" ? a.addedAt : 0,
        }))
      : [],
    checklists: Array.isArray(d.checklists)
      ? d.checklists.map((l: Record<string, unknown>) => ({
          id: str(l.id),
          title: str(l.title),
          items: Array.isArray(l.items)
            ? l.items.map((i: Record<string, unknown>) => ({ id: str(i.id), text: str(i.text), done: i.done === true }))
            : [],
        }))
      : [],
    commentCount: typeof d.commentCount === "number" ? Math.max(0, d.commentCount) : 0,
    dependsOn: Array.isArray(d.dependsOn) ? d.dependsOn.filter((x): x is string => typeof x === "string") : [],
    order: typeof d.order === "number" ? d.order : ms(d.createdAt),
    ganttOrder: typeof d.ganttOrder === "number" ? d.ganttOrder : null,
    critical: d.critical === true,
    createdBy: str(d.createdBy),
    updatedBy: str(d.updatedBy),
    createdAt: ms(d.createdAt),
    updatedAt: ms(d.updatedAt),
    completedAt: msOrNull(d.completedAt),
  };
}

export function toEvent(s: Snap): TeamEvent {
  const d = s.data() ?? {};
  return {
    id: s.id,
    title: str(d.title),
    description: str(d.description),
    type: d.type,
    startDate: str(d.startDate),
    endDate: str(d.endDate, str(d.startDate)),
    startTime: strOrNull(d.startTime),
    location: str(d.location),
    subteamId: strOrNull(d.subteamId),
    createdBy: str(d.createdBy),
    createdAt: ms(d.createdAt),
    updatedAt: ms(d.updatedAt),
  };
}

export function toJournal(s: Snap): JournalEntry {
  const d = s.data() ?? {};
  return {
    id: s.id,
    date: str(d.date),
    title: str(d.title),
    body: str(d.body),
    folder: str(d.folder),
    visibleTo: (ROLES as readonly string[]).includes(d.visibleTo) ? d.visibleTo : "member",
    authorId: str(d.authorId),
    updatedBy: str(d.updatedBy),
    createdAt: ms(d.createdAt),
    updatedAt: ms(d.updatedAt),
  };
}

export function toInvitation(s: Snap): Invitation {
  const d = s.data() ?? {};
  return {
    email: s.id,
    role: d.role,
    invitedBy: str(d.invitedBy),
    createdAt: ms(d.createdAt),
    acceptedAt: msOrNull(d.acceptedAt),
  };
}

export function toMention(s: Snap): Mention {
  const d = s.data() ?? {};
  // Older notifications have no kind; they are all journal mentions.
  const task = d.kind === "task";
  return {
    id: s.id,
    kind: task ? "task" : "journal",
    targetId: str(task ? d.taskId : d.entryId),
    title: str(task ? d.taskTitle : d.entryTitle),
    byName: str(d.byName),
    createdAt: ms(d.createdAt),
  };
}

export function toAudit(s: Snap): AuditLogEntry {
  const d = s.data() ?? {};
  return {
    id: s.id,
    action: str(d.action),
    actorId: str(d.actorId),
    actorName: str(d.actorName),
    targetType: str(d.targetType),
    targetId: str(d.targetId),
    summary: str(d.summary),
    createdAt: ms(d.createdAt),
  };
}

export function toResource(s: Snap): Resource {
  const d = s.data() ?? {};
  return {
    id: s.id,
    name: str(d.name),
    kind: (RESOURCE_KINDS as readonly string[]).includes(d.kind) ? d.kind : "robot",
    archived: d.archived === true,
    order: typeof d.order === "number" ? d.order : 0,
    createdAt: ms(d.createdAt),
    updatedAt: ms(d.updatedAt),
  };
}

export function toAgendaDay(s: Snap): AgendaDay {
  const d = s.data() ?? {};
  return {
    date: s.id,
    status: d.status === "published" ? "published" : "draft",
    publishedAt: msOrNull(d.publishedAt),
    publishedBy: strOrNull(d.publishedBy),
    updatedAt: ms(d.updatedAt),
  };
}

export function toAgendaItem(s: Snap): AgendaItem {
  const d = s.data() ?? {};
  return {
    id: s.id,
    date: str(d.date),
    title: str(d.title),
    description: str(d.description),
    startTime: str(d.startTime, "00:00"),
    endTime: str(d.endTime, "00:00"),
    location: str(d.location),
    category: (AGENDA_CATEGORIES as readonly string[]).includes(d.category) ? d.category : "other",
    subteamIds: strings(d.subteamIds),
    resourceIds: strings(d.resourceIds),
    notes: str(d.notes),
    rev: typeof d.rev === "number" ? d.rev : 0,
    createdBy: str(d.createdBy),
    updatedBy: str(d.updatedBy),
    createdAt: ms(d.createdAt),
    updatedAt: ms(d.updatedAt),
  };
}
