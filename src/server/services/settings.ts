import "server-only";
import { randomUUID } from "node:crypto";
import type { Actor } from "@/lib/domain";
import { assertCan } from "@/lib/permissions";
import { discordSettingsInput, parse, phasesInput } from "@/lib/validation";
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

/** The bot's exec role, exec channel and meeting reminder. */
export async function saveDiscordSettings(actor: Actor, raw: unknown): Promise<void> {
  assertCan(actor.role, "settings:manage", actor.admin);
  const discord = parse(discordSettingsInput, raw);
  const batch = db().batch();
  batch.set(col("settings").doc("app"), { discord }, { merge: true });
  audit(batch, actor, "settings.discord", "settings", "app", "Saved Discord settings");
  await batch.commit();
}
