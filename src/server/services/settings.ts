import "server-only";
import { randomUUID } from "node:crypto";
import type { Actor } from "@/lib/domain";
import { assertCan } from "@/lib/permissions";
import { parse, phasesInput } from "@/lib/validation";
import { col } from "../collections";
import { db } from "../firebase-admin";
import { audit } from "./common";

/** Replaces the season phases. Admins and mentors only; the whole list is saved at once. */
export async function savePhases(actor: Actor, raw: unknown): Promise<void> {
  assertCan(actor.role, "settings:manage", actor.admin);
  const phases = parse(phasesInput, raw).map((p) => ({ ...p, id: p.id || randomUUID().slice(0, 8) }));
  const batch = db().batch();
  batch.set(col("settings").doc("app"), { phases }, { merge: true });
  audit(batch, actor, "settings.phases", "settings", "app", `Saved ${phases.length} season phases`);
  await batch.commit();
}
