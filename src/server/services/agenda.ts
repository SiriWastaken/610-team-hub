import "server-only";
import type { DocumentReference, DocumentSnapshot, Transaction } from "firebase-admin/firestore";
import { findConflicts, formatRange } from "@/lib/agenda";
import type { Actor, AgendaDay, AgendaItem } from "@/lib/domain";
import { assertCan } from "@/lib/permissions";
import { agendaItemFields, agendaItemInput, agendaStatusInput, idInput, parse, revInput, ValidationError, type AgendaItemInput } from "@/lib/validation";
import { col, toAgendaDay, toAgendaItem, toResource } from "../collections";
import { db } from "../firebase-admin";
import { audit, ConflictError, NotFoundError, now } from "./common";

// Every write to an agenda entry runs in a transaction that reads and then writes that day's agenda
// document (`agendas/{date}`). Two saves touching the same day therefore cannot both commit from the same
// starting state: Firestore aborts and retries one, and the retry re-reads the day's entries and sees the
// other's reservation. That is what makes robot conflict checks safe under concurrent edits; the check in
// the browser only warns early.

const EDITABLE = Object.keys(agendaItemFields.shape) as (keyof AgendaItemInput)[];

const dayRef = (date: string) => col("agendas").doc(date);

/** Records that the day changed, creating it as a draft the first time anything is put on it. */
function touchDay(tx: Transaction, day: DocumentSnapshot) {
  if (day.exists) tx.update(day.ref, { updatedAt: now() });
  else tx.set(day.ref, { date: day.id, status: "draft", publishedAt: null, publishedBy: null, updatedAt: now() });
}

/**
 * Subteams must exist; robots must exist and be in service, except ones the entry already had, so retiring
 * a robot never blocks editing an entry that used it. Returns robot names for conflict messages.
 */
async function checkReferences(tx: Transaction, input: AgendaItemInput, kept: string[] = []): Promise<Map<string, string>> {
  const refs: DocumentReference[] = [...input.subteamIds.map((id) => col("subteams").doc(id)), ...input.resourceIds.map((id) => col("resources").doc(id))];
  const snaps = refs.length ? await tx.getAll(...refs) : [];
  const names = new Map<string, string>();
  for (const s of snaps) {
    const field = s.ref.parent.id === "subteams" ? "subteamIds" : "resourceIds";
    if (!s.exists) throw new ValidationError("A linked item no longer exists", { [field]: "This item no longer exists" });
    if (field === "resourceIds") {
      const r = toResource(s);
      if (r.archived && !kept.includes(r.id)) throw new ValidationError(`${r.name} is retired`, { resourceIds: `${r.name} is retired and cannot be booked` });
      names.set(r.id, r.name);
    }
  }
  return names;
}

async function assertAvailable(tx: Transaction, candidate: AgendaItemInput & { id: string }, names: Map<string, string>) {
  if (candidate.resourceIds.length === 0) return;
  const sameDay = (await tx.get(col("agendaItems").where("date", "==", candidate.date))).docs.map(toAgendaItem);
  const [c] = findConflicts(candidate, sameDay);
  if (!c) return;
  const other = sameDay.find((i) => i.id === c.with.id)!;
  throw new ConflictError(`${names.get(c.resourceId) ?? "That robot"} is already booked ${formatRange(other)} for "${other.title}". Pick another time or robot.`);
}

export async function createAgendaItem(actor: Actor, raw: unknown): Promise<AgendaItem> {
  assertCan(actor.role, "agenda:write", actor.admin);
  const input = parse(agendaItemInput, raw);
  const ref = col("agendaItems").doc();
  await db().runTransaction(async (tx) => {
    const day = await tx.get(dayRef(input.date));
    const names = await checkReferences(tx, input);
    await assertAvailable(tx, { ...input, id: ref.id }, names);
    tx.set(ref, { ...input, rev: 1, createdBy: actor.uid, updatedBy: actor.uid, createdAt: now(), updatedAt: now() });
    touchDay(tx, day);
  });
  return toAgendaItem(await ref.get());
}

/**
 * Applies only the fields sent (a drag sends just the date and times), validates the merged entry as a
 * whole, and re-checks reservations. With `rev`, an edit made from an out-of-date copy is refused.
 */
export async function updateAgendaItem(actor: Actor, itemId: string, raw: unknown): Promise<AgendaItem> {
  assertCan(actor.role, "agenda:write", actor.admin);
  if (typeof raw !== "object" || raw === null) throw new ValidationError("Nothing to update", {});
  const rev = parse(revInput, (raw as { rev?: unknown }).rev);
  const patch = Object.fromEntries(Object.entries(raw).filter(([k, v]) => EDITABLE.includes(k as keyof AgendaItemInput) && v !== undefined));
  const ref = col("agendaItems").doc(parse(idInput, itemId));
  let saved: AgendaItem | null = null;
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new NotFoundError("Agenda entry");
    const current = toAgendaItem(snap);
    if (rev !== undefined && rev !== current.rev) {
      throw new ConflictError("Someone else changed this entry while you were editing it. Close it and open it again to see their changes.");
    }
    const input = parse(agendaItemInput, { ...pick(current), ...patch });
    const days = await tx.getAll(...new Set([current.date, input.date].map(dayRef)));
    const names = await checkReferences(tx, input, current.resourceIds);
    await assertAvailable(tx, { ...input, id: ref.id }, names);
    tx.update(ref, { ...input, rev: current.rev + 1, updatedBy: actor.uid, updatedAt: now() });
    days.forEach((d) => touchDay(tx, d));
    saved = { ...current, ...input, rev: current.rev + 1 };
  });
  return saved!;
}

function pick(item: AgendaItem): AgendaItemInput {
  return Object.fromEntries(EDITABLE.map((k) => [k, item[k]])) as AgendaItemInput;
}

export async function deleteAgendaItem(actor: Actor, itemId: string): Promise<void> {
  assertCan(actor.role, "agenda:write", actor.admin);
  const ref = col("agendaItems").doc(parse(idInput, itemId));
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new NotFoundError("Agenda entry");
    const item = toAgendaItem(snap);
    const day = await tx.get(dayRef(item.date));
    tx.delete(ref);
    touchDay(tx, day);
    audit(tx, actor, "agenda.delete", "agendaItem", ref.id, `Deleted "${item.title}" from ${item.date}`);
  });
}

/** Publishing shows the day's agenda to everyone; returning it to draft hides it from members again. */
export async function setAgendaStatus(actor: Actor, raw: unknown): Promise<AgendaDay> {
  assertCan(actor.role, "agenda:write", actor.admin);
  const { date, status } = parse(agendaStatusInput, raw);
  const ref = dayRef(date);
  await db().runTransaction(async (tx) => {
    const day = await tx.get(ref);
    const count = (await tx.get(col("agendaItems").where("date", "==", date).limit(1))).size;
    if (status === "published" && count === 0) throw new ValidationError("Add an entry before publishing", { form: "Add an entry before publishing" });
    if (!day.exists && status === "draft") return;
    const published = status === "published";
    tx.set(ref, { date, status, publishedAt: published ? now() : null, publishedBy: published ? actor.uid : null, updatedAt: now() }, { merge: true });
    audit(tx, actor, published ? "agenda.publish" : "agenda.unpublish", "agenda", date, `${published ? "Published" : "Unpublished"} the agenda for ${date}`);
  });
  return toAgendaDay(await ref.get());
}
