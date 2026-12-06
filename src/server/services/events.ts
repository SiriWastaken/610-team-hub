import "server-only";
import type { Actor, TeamEvent } from "@/lib/domain";
import { assertCan } from "@/lib/permissions";
import { eventInput, parse, ValidationError } from "@/lib/validation";
import { col, toEvent } from "../collections";
import { NotFoundError, now } from "./common";

async function parseEvent(raw: unknown) {
  const input = parse(eventInput, raw);
  if (input.subteamId && !(await col("subteams").doc(input.subteamId).get()).exists) {
    throw new ValidationError("That subteam no longer exists", { subteamId: "This subteam no longer exists" });
  }
  return input;
}

export async function createEvent(actor: Actor, raw: unknown): Promise<TeamEvent> {
  assertCan(actor.role, "event:write", actor.admin);
  const input = await parseEvent(raw);
  const ref = col("events").doc();
  await ref.set({ ...input, createdBy: actor.uid, createdAt: now(), updatedAt: now() });
  return toEvent(await ref.get());
}

export async function updateEvent(actor: Actor, eventId: string, raw: unknown): Promise<void> {
  assertCan(actor.role, "event:write", actor.admin);
  const input = await parseEvent(raw);
  const ref = col("events").doc(eventId);
  if (!(await ref.get()).exists) throw new NotFoundError("Event");
  await ref.update({ ...input, updatedAt: now() });
}

export async function deleteEvent(actor: Actor, eventId: string): Promise<void> {
  assertCan(actor.role, "event:write", actor.admin);
  const ref = col("events").doc(eventId);
  if (!(await ref.get()).exists) throw new NotFoundError("Event");
  await ref.delete();
}
