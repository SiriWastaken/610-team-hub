// Shared domain types. Everything here is plain, serializable data that can cross the server/client boundary.
// Firestore Timestamps are converted to epoch milliseconds; calendar dates are "YYYY-MM-DD" strings.

export const ROLES = ["member", "executive", "mentor"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  member: "Member",
  executive: "Executive",
  mentor: "Mentor",
};

/** Who can read a journal entry: that role and everyone above it. */
export const VISIBILITY_LABELS: Record<Role, string> = {
  member: "Everyone",
  executive: "Executives and mentors",
  mentor: "Mentors only",
};

export const TASK_STATUSES = ["not_started", "in_progress", "blocked", "completed"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const STATUS_LABELS: Record<TaskStatus, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  blocked: "Blocked",
  completed: "Completed",
};

export const TASK_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

export const EVENT_TYPES = ["competition", "meeting", "build", "outreach", "other"] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const EVENT_TYPE_LABELS: Record<EventType, string> = {
  competition: "Competition",
  meeting: "Meeting",
  build: "Build session",
  outreach: "Outreach",
  other: "Other",
};

/** Keys into the subteam palette defined in globals.css (--sub-<key>). */
export const SUBTEAM_COLORS = ["green", "blue", "amber", "violet", "rose", "teal", "orange", "slate"] as const;
export type SubteamColor = (typeof SUBTEAM_COLORS)[number];

/** A calendar date in the team's local time, formatted YYYY-MM-DD. */
export type DateString = string;

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string | null;
  role: Role;
  disabled: boolean;
  createdAt: number;
  lastLoginAt: number | null;
}

export interface Subteam {
  id: string;
  name: string;
  description: string;
  color: SubteamColor;
  discordChannelId: string | null;
  order: number;
  createdAt: number;
  updatedAt: number;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  subteamId: string | null;
  archived: boolean;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  subteamId: string;
  status: TaskStatus;
  priority: TaskPriority;
  startDate: DateString | null;
  dueDate: DateString | null;
  projectId: string | null;
  /** Members on the card, like Trello. */
  assigneeIds: string[];
  dependsOn: string[];
  attachments: Attachment[];
  checklists: Checklist[];
  commentCount: number;
  /** Position within its board column, ascending. Defaults to createdAt (ms) for older tasks. */
  order: number;
  /** Row position on the timeline, set by dragging; null until someone moves it. */
  ganttOrder: number | null;
  /** Marked by an executive as on the critical path: drawn in red on the timeline. */
  critical: boolean;
  createdBy: string;
  updatedBy: string;
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
}

export interface Checklist {
  id: string;
  title: string;
  items: ChecklistItem[];
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface Attachment {
  id: string;
  url: string;
  title: string;
  /** "drive" for Google Drive and Docs links, so they can show the Drive icon. */
  kind: "link" | "drive";
  addedBy: string;
  addedAt: number;
}

export interface TaskComment {
  id: string;
  taskId: string;
  authorId: string;
  body: string;
  createdAt: number;
}

export interface TeamEvent {
  id: string;
  title: string;
  description: string;
  type: EventType;
  startDate: DateString;
  endDate: DateString;
  startTime: string | null;
  location: string;
  subteamId: string | null;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface JournalEntry {
  id: string;
  date: DateString;
  title: string;
  body: string;
  /** "" when the entry is not in a folder. */
  folder: string;
  visibleTo: Role;
  authorId: string;
  updatedBy: string;
  createdAt: number;
  updatedAt: number;
}

/** Someone @mentioned this person in a journal entry, or on a card's description or comments. */
export interface Mention {
  id: string;
  kind: "journal" | "task";
  /** The journal entry or task. */
  targetId: string;
  title: string;
  byName: string;
  createdAt: number;
}

export interface Invitation {
  email: string;
  role: Role;
  invitedBy: string;
  createdAt: number;
  acceptedAt: number | null;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  actorId: string;
  actorName: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt: number;
}

/** Minimal identity used for authorization decisions on the server. */
export interface Actor {
  uid: string;
  role: Role;
  displayName: string;
  /** Listed in ADMIN_EMAILS. Adds a few permissions; see permissions.ts. */
  admin?: boolean;
}

export type ActionResult<T = null> =
  | { ok: true; data: T }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };
