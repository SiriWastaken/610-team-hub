import "server-only";
import { randomInt } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import type { Actor } from "@/lib/domain";
import { ValidationError } from "@/lib/validation";
import { isAdminEmail } from "../admins";
import { col, toUser } from "../collections";
import { db } from "../firebase-admin";
import { ConflictError } from "./common";

const CODE_MINUTES = 10;
/** No 0, O, 1 or I, so a code read off a screen is typed right. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** A short code the signed-in person types into Discord as `/link`. It works once, for ten minutes. */
export async function createLinkCode(actor: Actor): Promise<string> {
  const code = Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  const old = await col("discordLinks").where("uid", "==", actor.uid).get();
  const batch = db().batch();
  old.docs.forEach((d) => batch.delete(d.ref));
  batch.set(col("discordLinks").doc(code), { uid: actor.uid, expiresAt: Timestamp.fromMillis(Date.now() + CODE_MINUTES * 60_000) });
  await batch.commit();
  return code;
}

/** Called by the bot when someone runs `/link`. Returns the Team Hub name now tied to that Discord account. */
export async function linkDiscord(rawCode: string, discordId: string): Promise<string> {
  const ref = col("discordLinks").doc(rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, "") || "-");
  const bad = new ValidationError("That code is not valid or has run out. Get a new one in Team Hub.", {});
  return db().runTransaction(async (tx) => {
    const link = await tx.get(ref);
    if (!link.exists || (link.get("expiresAt") as Timestamp).toMillis() < Date.now()) throw bad;
    const user = await tx.get(col("users").doc(link.get("uid")));
    if (!user.exists) throw bad;
    const taken = await tx.get(col("users").where("discordId", "==", discordId).limit(1));
    if (!taken.empty && taken.docs[0].id !== user.id) throw new ConflictError("That Discord account is already linked to someone else.");
    tx.update(user.ref, { discordId });
    tx.delete(ref);
    return toUser(user).displayName;
  });
}

export async function unlinkDiscord(uid: string): Promise<void> {
  await col("users").doc(uid).update({ discordId: FieldValue.delete() });
}

/** Who a Discord account is in Team Hub, with their current role. Null when not linked or disabled. */
export async function actorForDiscord(discordId: string): Promise<Actor | null> {
  const snap = await col("users").where("discordId", "==", discordId).limit(1).get();
  if (snap.empty) return null;
  const user = toUser(snap.docs[0]);
  if (user.disabled) return null;
  return { uid: user.uid, role: user.role, displayName: user.displayName, admin: isAdminEmail(user.email) };
}
