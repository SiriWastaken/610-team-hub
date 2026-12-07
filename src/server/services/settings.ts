import "server-only";
import { z } from "zod";
import type { Actor } from "@/lib/domain";
import { assertCan } from "@/lib/permissions";
import { parse } from "@/lib/validation";
import { col } from "../collections";
import { db } from "../firebase-admin";
import { audit, now } from "./common";

/** Shows or hides the critical path on everyone's timeline. Executives, mentors and admins only. */
export async function setCriticalPath(actor: Actor, raw: unknown): Promise<void> {
  assertCan(actor.role, "task:write", actor.admin);
  const on = parse(z.boolean(), raw);
  const batch = db().batch();
  batch.set(col("settings").doc("timeline"), { criticalPath: on, updatedBy: actor.uid, updatedAt: now() }, { merge: true });
  audit(batch, actor, "settings.criticalPath", "settings", "timeline", `${on ? "Showed" : "Hid"} the critical path on the timeline`);
  await batch.commit();
}
