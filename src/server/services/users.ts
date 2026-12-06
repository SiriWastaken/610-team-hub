import "server-only";
import type { Actor, Invitation, UserProfile } from "@/lib/domain";
import { assertCan, can, ForbiddenError } from "@/lib/permissions";
import { invitationInput, parse, renameInput, roleChangeInput } from "@/lib/validation";
import { isAdminEmail } from "../admins";
import { col, toInvitation, toUser } from "../collections";
import { adminAuth, db } from "../firebase-admin";
import { audit, ConflictError, NotFoundError, now } from "./common";

export interface SignInIdentity {
  uid: string;
  email: string | undefined;
  emailVerified: boolean;
  name: string | undefined;
  picture: string | undefined;
}

/** School Google accounts join on their own as members. Anyone else needs a mentor's invitation. */
export const SCHOOL_DOMAIN = "crescentschool.org";

/**
 * Runs on every sign-in. Existing users get their last-login time updated. A first-time user is admitted
 * with the invited role if a mentor invited their email, or as a member if it is a school account or listed in ADMIN_EMAILS.
 * Returns null when the person has no access.
 */
export async function resolveSignIn(identity: SignInIdentity): Promise<UserProfile | null> {
  const userRef = col("users").doc(identity.uid);
  const email = identity.email?.toLowerCase();
  const admitted = await db().runTransaction(async (tx) => {
    const user = await tx.get(userRef);
    if (user.exists) {
      if (user.get("disabled") === true) return false;
      tx.update(userRef, { lastLoginAt: now(), ...(identity.picture ? { photoURL: identity.picture } : {}) });
      return true;
    }
    // Both paths trust the email, so only a provider-verified address counts.
    if (!email || !identity.emailVerified) return false;
    const inviteRef = col("invitations").doc(email);
    const invite = await tx.get(inviteRef);
    const invited = invite.exists && !invite.get("acceptedAt");
    if (!invited && !email.endsWith(`@${SCHOOL_DOMAIN}`) && !isAdminEmail(email)) return false;
    tx.create(userRef, {
      email,
      displayName: identity.name || email.split("@")[0],
      photoURL: identity.picture ?? null,
      role: invited ? invite.get("role") : "member",
      disabled: false,
      createdAt: now(),
      lastLoginAt: now(),
    });
    if (invited) tx.update(inviteRef, { acceptedAt: now(), acceptedBy: identity.uid });
    return true;
  });
  return admitted ? toUser(await userRef.get()) : null;
}

export async function changeRole(actor: Actor, raw: unknown): Promise<void> {
  assertCan(actor.role, "user:manage");
  const { uid, role } = parse(roleChangeInput, raw);
  if (uid === actor.uid) throw new ConflictError("You cannot change your own role. Ask another mentor.");
  const ref = col("users").doc(uid);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new NotFoundError("User");
    tx.update(ref, { role });
    audit(tx, actor, "user.role", "user", uid, `Changed ${snap.get("displayName")} from ${snap.get("role")} to ${role}`);
  });
}

/** Mentors can remove anyone else. ADMIN_EMAILS admins can remove (and restore) members only. */
export async function setUserDisabled(actor: Actor, uid: string, disabled: boolean): Promise<void> {
  const mentor = can(actor.role, "user:manage");
  if (!mentor && !actor.admin) throw new ForbiddenError();
  if (uid === actor.uid) throw new ConflictError("You cannot disable your own account.");
  const ref = col("users").doc(uid);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new NotFoundError("User");
    if (!mentor && snap.get("role") !== "member") throw new ForbiddenError("Admins can remove members only. Ask a mentor.");
    tx.update(ref, { disabled });
    audit(tx, actor, disabled ? "user.disable" : "user.enable", "user", uid, `${disabled ? "Removed" : "Restored"} access for ${snap.get("displayName")}`);
  });
  // The Firestore flag already blocks access; revoking tokens also ends any open Firebase client session.
  if (disabled) {
    await adminAuth()
      .revokeRefreshTokens(uid)
      .catch((e: { code?: string }) => {
        if (e.code !== "auth/user-not-found") throw e;
      });
  }
}

export async function renameUser(actor: Actor, raw: unknown): Promise<void> {
  assertCan(actor.role, "user:rename", actor.admin);
  const { uid, displayName } = parse(renameInput, raw);
  const ref = col("users").doc(uid);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new NotFoundError("User");
    tx.update(ref, { displayName });
    audit(tx, actor, "user.rename", "user", uid, `Renamed ${snap.get("displayName")} to ${displayName}`);
  });
}

export async function createInvitation(actor: Actor, raw: unknown): Promise<Invitation> {
  assertCan(actor.role, "invitation:manage", actor.admin);
  const { email, role } = parse(invitationInput, raw);
  const existingUser = await col("users").where("email", "==", email).limit(1).get();
  if (!existingUser.empty) throw new ConflictError("That person already has an account. Change their role instead.");
  const ref = col("invitations").doc(email);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists && !snap.get("acceptedAt")) throw new ConflictError("That email has already been invited.");
    tx.set(ref, { role, invitedBy: actor.uid, createdAt: now(), acceptedAt: null });
    audit(tx, actor, "invitation.create", "invitation", email, `Invited ${email} as ${role}`);
  });
  return toInvitation(await ref.get());
}

export async function revokeInvitation(actor: Actor, email: string): Promise<void> {
  assertCan(actor.role, "invitation:manage", actor.admin);
  const ref = col("invitations").doc(email.toLowerCase());
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new NotFoundError("Invitation");
    tx.delete(ref);
    audit(tx, actor, "invitation.revoke", "invitation", email, `Revoked invitation for ${email}`);
  });
}
