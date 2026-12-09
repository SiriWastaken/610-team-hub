import "server-only";
import { FieldValue, type DocumentData, type DocumentSnapshot } from "firebase-admin/firestore";
import type { Actor } from "@/lib/domain";
import { ISSUE_CATEGORIES, issueConvertInput, issueCategoryInput, issueFixInput, issueInput, issueMediaInput, issueNoteInput, type Issue } from "@/lib/issues";
import { can, ForbiddenError } from "@/lib/permissions";
import { idInput, parse } from "@/lib/validation";
import { col } from "../collections";
import { NotFoundError, now } from "./common";
import { createTask } from "./tasks";

function toIssue(s: DocumentSnapshot<DocumentData>): Issue {
  const d = s.data() ?? {};
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    id: s.id,
    text: str(d.text),
    robotId: str(d.robotId) || null,
    // `category` is the single tag older issues were saved with.
    categories: ISSUE_CATEGORIES.filter((c) => (Array.isArray(d.categories) ? d.categories.includes(c) : d.category === c)),
    competition: d.competition === true,
    match: str(d.match),
    description: str(d.description),
    fixed: d.fixed === true,
    fix: str(d.fix),
    media: Array.isArray(d.media)
      ? d.media.filter((m: DocumentData) => typeof m?.url === "string").map((m: DocumentData) => ({ url: m.url, title: str(m.title) }))
      : [],
    taskId: str(d.taskId) || null,
    createdBy: str(d.createdBy),
    createdAt: typeof d.createdAt?.toMillis === "function" ? d.createdAt.toMillis() : 0,
  };
}

/** Newest first; a robot log stays small, so no paging. */
export async function listIssues(_actor: Actor): Promise<Issue[]> {
  return (await col("issues").orderBy("createdAt", "desc").limit(500).get()).docs.map(toIssue);
}

/** Anyone on the team can log an issue: it must take seconds. */
export async function logIssue(actor: Actor, raw: unknown): Promise<void> {
  const input = parse(issueInput, raw);
  await col("issues").add({ ...input, match: input.competition ? input.match : "", fixed: false, fix: "", media: [], taskId: null, createdBy: actor.uid, createdAt: now() });
}

export async function setIssueFixed(_actor: Actor, issueId: string, raw: unknown): Promise<void> {
  const { fixed, fix } = parse(issueFixInput, raw);
  const ref = col("issues").doc(parse(idInput, issueId));
  if (!(await ref.get()).exists) throw new NotFoundError("Issue");
  // Reopening keeps the note, so a fix that did not hold is still on record.
  await ref.update(fixed ? { fixed, fix } : { fixed });
}

export async function setIssueCategory(_actor: Actor, issueId: string, raw: unknown): Promise<void> {
  const { categories } = parse(issueCategoryInput, raw);
  const ref = col("issues").doc(parse(idInput, issueId));
  if (!(await ref.get()).exists) throw new NotFoundError("Issue");
  await ref.update({ categories });
}

export async function setIssueNote(_actor: Actor, issueId: string, raw: unknown): Promise<void> {
  const { description } = parse(issueNoteInput, raw);
  const ref = col("issues").doc(parse(idInput, issueId));
  if (!(await ref.get()).exists) throw new NotFoundError("Issue");
  await ref.update({ description });
}

export async function addIssueMedia(_actor: Actor, issueId: string, raw: unknown): Promise<void> {
  const media = parse(issueMediaInput, raw);
  const ref = col("issues").doc(parse(idInput, issueId));
  if (!(await ref.get()).exists) throw new NotFoundError("Issue");
  await ref.update({ media: FieldValue.arrayUnion(media) });
}

export async function removeIssueMedia(_actor: Actor, issueId: string, raw: unknown): Promise<void> {
  const media = parse(issueMediaInput, raw);
  await col("issues").doc(parse(idInput, issueId)).update({ media: FieldValue.arrayRemove(media) });
}

/** The person who logged it, or an executive, can remove it. */
export async function deleteIssue(actor: Actor, issueId: string): Promise<void> {
  const ref = col("issues").doc(parse(idInput, issueId));
  const snap = await ref.get();
  if (!snap.exists) throw new NotFoundError("Issue");
  if (snap.get("createdBy") !== actor.uid && !can(actor.role, "task:write", actor.admin)) {
    throw new ForbiddenError("Only the person who logged this, or an executive, can delete it.");
  }
  await ref.delete();
}

/** Creates a task from the issue and links the two. Converting twice returns the existing task. */
export async function convertIssueToTask(actor: Actor, raw: unknown): Promise<string> {
  const { issueId, subteamId } = parse(issueConvertInput, raw);
  const ref = col("issues").doc(issueId);
  const snap = await ref.get();
  if (!snap.exists) throw new NotFoundError("Issue");
  const issue = toIssue(snap);
  if (issue.taskId) return issue.taskId;
  const robot = issue.robotId ? (await col("resources").doc(issue.robotId).get()).get("name") : null;
  const context = [robot, issue.match].filter(Boolean).join(", ");
  const task = await createTask(actor, {
    title: issue.text.slice(0, 200),
    description: `Robot issue${context ? ` (${context})` : ""}: ${issue.text}${issue.description ? `\n\n${issue.description}` : ""}`,
    subteamId,
  });
  await ref.update({ taskId: task.id });
  return task.id;
}
