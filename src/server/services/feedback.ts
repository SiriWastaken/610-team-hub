import "server-only";
import type { Actor } from "@/lib/domain";
import { feedbackInput, type Feedback } from "@/lib/feedback";
import { assertCan } from "@/lib/permissions";
import { idInput, parse } from "@/lib/validation";
import { col } from "../collections";
import { NotFoundError, now } from "./common";

/** Anyone signed in can send feedback. */
export async function sendFeedback(actor: Actor, raw: unknown): Promise<void> {
  const { message, page } = parse(feedbackInput, raw);
  await col("feedback").add({ message, page, byId: actor.uid, byName: actor.displayName, resolved: false, createdAt: now() });
}

/** Open items first, newest first within each. Feedback stays small, so no paging. */
export async function listFeedback(actor: Actor): Promise<Feedback[]> {
  assertCan(actor.role, "feedback:manage", actor.admin);
  const snap = await col("feedback").orderBy("createdAt", "desc").limit(300).get();
  const items = snap.docs.map((s): Feedback => {
    const d = s.data();
    return {
      id: s.id,
      message: String(d.message ?? ""),
      page: String(d.page ?? ""),
      byId: String(d.byId ?? ""),
      byName: String(d.byName ?? ""),
      resolved: d.resolved === true,
      createdAt: typeof d.createdAt?.toMillis === "function" ? d.createdAt.toMillis() : 0,
    };
  });
  return [...items.filter((f) => !f.resolved), ...items.filter((f) => f.resolved)];
}

export async function setFeedbackResolved(actor: Actor, id: string, resolved: boolean): Promise<void> {
  assertCan(actor.role, "feedback:manage", actor.admin);
  const ref = col("feedback").doc(parse(idInput, id));
  if (!(await ref.get()).exists) throw new NotFoundError("Feedback");
  await ref.update({ resolved });
}

export async function deleteFeedback(actor: Actor, id: string): Promise<void> {
  assertCan(actor.role, "feedback:manage", actor.admin);
  await col("feedback").doc(parse(idInput, id)).delete();
}
