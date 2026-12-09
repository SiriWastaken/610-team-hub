import { z } from "zod";
import { isDateString } from "./dates";
import { AGENDA_CATEGORIES, EVENT_TYPES, RESOURCE_KINDS, ROLES, SUBTEAM_COLORS, TASK_PRIORITIES, TASK_STATUSES } from "./domain";

const id = z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/, "Invalid id");
export const idInput = id;
const text = (max: number) => z.string().trim().max(max);
const required = (label: string, max: number) => z.string().trim().min(1, `${label} is required`).max(max);
const dateString = z.string().refine(isDateString, "Use a valid date");
/** Empty strings from forms mean "not set". */
const optionalDate = z
  .union([dateString, z.literal(""), z.null()])
  .transform((v) => (v ? v : null));
const optionalId = z.union([id, z.literal(""), z.null()]).transform((v) => (v ? v : null));

/** Every editable task field. Updates merge a partial patch into the stored task, then validate the result with taskInput. */
export const taskFields = z.object({
    title: required("Title", 200),
    description: text(5000).default(""),
    subteamId: id,
    status: z.enum(TASK_STATUSES).default("not_started"),
    priority: z.enum(TASK_PRIORITIES).default("medium"),
    startDate: optionalDate.default(null),
    dueDate: optionalDate.default(null),
    projectId: optionalId.default(null),
    assigneeIds: z.array(id).max(10).default([]),
    dependsOn: z.array(id).max(20).default([]),
    critical: z.boolean().default(false),
    order: z.number().finite().optional(),
  });
export const taskInput = taskFields
  .refine((t) => !t.startDate || !t.dueDate || t.startDate <= t.dueDate, {
    message: "Start date must be on or before the due date",
    path: ["startDate"],
  });
export type TaskInput = z.infer<typeof taskInput>;

export const commentInput = z.object({ body: required("Comment", 5000) });

export const attachmentInput = z.object({
  url: z
    .string()
    .trim()
    .max(2000)
    .url("Paste a full link, starting with https://")
    .refine((u) => /^https?:\/\//i.test(u), "Only http and https links can be attached"),
  title: text(200).default(""),
});

const listId = { listId: id };
const itemId = { listId: id, itemId: id };
const listTitle = required("Checklist name", 100);
const itemText = required("Item", 500);
/** One change to a card's checklists; see applyChecklistOp. New lists and items carry the id the card made for them. */
export const checklistOp = z.discriminatedUnion("op", [
  z.object({ op: z.literal("addList"), ...listId, title: listTitle }),
  z.object({ op: z.literal("renameList"), ...listId, title: listTitle }),
  z.object({ op: z.literal("deleteList"), ...listId }),
  z.object({ op: z.literal("addItem"), ...itemId, text: itemText }),
  z.object({ op: z.literal("editItem"), ...itemId, text: itemText }),
  z.object({ op: z.literal("toggleItem"), ...itemId, done: z.boolean() }),
  z.object({ op: z.literal("deleteItem"), ...itemId }),
]);
export type ChecklistOp = z.infer<typeof checklistOp>;

/** Every visible task of one timeline group, top to bottom. */
export const ganttOrderInput = z.array(id).min(1).max(500).refine((ids) => new Set(ids).size === ids.length, "Duplicate task");

export const taskStatusInput = z.object({ taskId: id, status: z.enum(TASK_STATUSES), order: z.number().finite().optional() });

export const projectInput = z.object({
  name: required("Name", 120),
  description: text(2000).default(""),
  subteamId: optionalId.default(null),
});
export type ProjectInput = z.infer<typeof projectInput>;

export const eventInput = z
  .object({
    title: required("Title", 200),
    description: text(2000).default(""),
    type: z.enum(EVENT_TYPES),
    startDate: dateString,
    endDate: optionalDate.default(null),
    startTime: z
      .union([z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM"), z.literal(""), z.null()])
      .transform((v) => (v ? v : null))
      .default(null),
    location: text(200).default(""),
    subteamId: optionalId.default(null),
  })
  .transform((e) => ({ ...e, endDate: e.endDate ?? e.startDate }))
  .refine((e) => e.startDate <= e.endDate, { message: "End date must be on or after the start date", path: ["endDate"] });
export type EventInput = z.infer<typeof eventInput>;

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");
const uniqueIds = (max: number, what: string) =>
  z
    .array(id)
    .max(max, `Pick at most ${max} ${what}`)
    .default([])
    .refine((ids) => new Set(ids).size === ids.length, `Each ${what.replace(/s$/, "")} can be picked once`);

/** Every editable agenda entry field. Edits merge a patch into the stored entry, then validate it with agendaItemInput. */
export const agendaItemFields = z.object({
  date: dateString,
  title: required("Title", 200),
  description: text(2000).default(""),
  startTime: time,
  endTime: time,
  location: text(200).default(""),
  category: z.enum(AGENDA_CATEGORIES).default("build"),
  subteamIds: uniqueIds(20, "subteams"),
  resourceIds: uniqueIds(10, "robots"),
  notes: text(2000).default(""),
});
export const agendaItemInput = agendaItemFields.refine((e) => e.startTime < e.endTime, {
  message: "End time must be after the start time",
  path: ["endTime"],
});
export type AgendaItemInput = z.infer<typeof agendaItemInput>;
/** The revision an edit was made from; a stale one is refused. Optional, so a drag can move an entry without it. */
export const revInput = z.number().int().nonnegative().optional();

export const agendaStatusInput = z.object({ date: dateString, status: z.enum(["draft", "published"]) });

export const resourceInput = z.object({
  name: required("Name", 60),
  kind: z.enum(RESOURCE_KINDS).default("robot"),
});
export type ResourceInput = z.infer<typeof resourceInput>;

export const journalInput = z.object({
  date: dateString,
  title: text(200).default(""),
  body: text(100_000).default(""),
  folder: text(60).default(""),
  visibleTo: z.enum(ROLES).default("member"),
});
export type JournalInput = z.infer<typeof journalInput>;
export const journalBody = z.string().max(100_000);
/** An autosave carries the version it started from, so the server can merge in anyone else's edits. */
export const journalUpdate = journalInput.extend({ base: journalInput.optional() });

/** A Discord role, channel or user ID; empty means not set. */
const discordId = z
  .union([z.string().trim().regex(/^\d{15,25}$/, "Discord IDs are 15 to 25 digits"), z.literal(""), z.null()])
  .transform((v) => (v ? v : null));

export const discordSettingsInput = z.object({
  execRoleId: discordId.default(null),
  execChannelId: discordId.default(null),
  reminder: z.object({
    enabled: z.boolean(),
    days: z.array(z.number().int().min(0).max(6)).max(7),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 16:00"),
    message: text(1000),
    agendaUrl: z.union([z.url("Enter a full link, starting with https://"), z.literal("")]),
    keyword: text(40),
  }),
});

export const subteamInput = z.object({
  name: required("Name", 60),
  description: text(500).default(""),
  color: z.enum(SUBTEAM_COLORS),
  discordChannelId: z
    .union([z.string().trim().regex(/^\d{15,25}$/, "Discord channel IDs are 15 to 25 digits"), z.literal(""), z.null()])
    .transform((v) => (v ? v : null))
    .default(null),
  discordRoleId: discordId.default(null),
});
export type SubteamInput = z.infer<typeof subteamInput>;

export const phasesInput = z
  .array(
    z
      .object({
        id: z.union([id, z.literal("")]).default(""),
        name: required("Name", 40),
        startDate: dateString,
        endDate: dateString,
        color: z.enum(SUBTEAM_COLORS),
      })
      .refine((p) => p.startDate <= p.endDate, { message: "The end is before the start", path: ["endDate"] }),
  )
  .max(20, "Use 20 phases or fewer");

export const journalMoveInput = z.object({ ids: z.array(id).min(1).max(200), folder: text(60) });

export const invitationInput = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address")),
  role: z.enum(ROLES),
});
export type InvitationInput = z.infer<typeof invitationInput>;

export const roleChangeInput = z.object({ uid: id, role: z.enum(ROLES) });
export const renameInput = z.object({ uid: id, displayName: z.string().trim().min(1, "Enter a name").max(80, "Use 80 characters or fewer") });

export class ValidationError extends Error {
  constructor(
    message: string,
    readonly fieldErrors: Record<string, string>,
  ) {
    super(message);
    this.name = "ValidationError";
  }
}

/** Parse untrusted input or throw a ValidationError carrying per-field messages. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const fieldErrors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? "form");
    fieldErrors[key] ??= issue.message;
  }
  throw new ValidationError(Object.values(fieldErrors)[0] ?? "Invalid input", fieldErrors);
}
