import "server-only";
import type { Actor, Invitation, UserProfile } from "@/lib/domain";
import { assertCan, ForbiddenError } from "@/lib/permissions";
import { invitationInput, parse, renameInput, roleChangeInput, ValidationError } from "@/lib/validation";
import { FieldValue } from "firebase-admin/firestore";
import { isAdminEmail } from "../admins";
import { col, toInvitation, toUser } from "../collections";
import { adminAuth, db } from "../firebase-admin";
import { audit, chunk, ConflictError, NotFoundError, now } from "./common";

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

/** ADMIN_EMAILS admins who are not mentors themselves cannot touch mentors. */
function assertNotManagingMentor(actor: Actor, targetRole: unknown, newRole?: string): void {
  if (actor.role === "mentor" || !actor.admin) return;
  if (targetRole === "mentor" || newRole === "mentor") throw new ForbiddenError("Only mentors can manage mentors.");
}

export async function changeRole(actor: Actor, raw: unknown): Promise<void> {
  assertCan(actor.role, "user:manage", actor.admin);
  const { uid, role } = parse(roleChangeInput, raw);
  if (uid === actor.uid) throw new ConflictError("You cannot change your own role. Ask another mentor.");
  const ref = col("users").doc(uid);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new NotFoundError("User");
    assertNotManagingMentor(actor, snap.get("role"), role);
    tx.update(ref, { role });
    audit(tx, actor, "user.role", "user", uid, `Changed ${snap.get("displayName")} from ${snap.get("role")} to ${role}`);
  });
}

export async function setUserDisabled(actor: Actor, uid: string, disabled: boolean): Promise<void> {
  assertCan(actor.role, "user:manage", actor.admin);
  if (uid === actor.uid) throw new ConflictError("You cannot disable your own account.");
  const ref = col("users").doc(uid);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new NotFoundError("User");
    assertNotManagingMentor(actor, snap.get("role"));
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
    assertNotManagingMentor(actor, snap.get("role"));
    tx.update(ref, { displayName });
    audit(tx, actor, "user.rename", "user", uid, `Renamed ${snap.get("displayName")} to ${displayName}`);
  });
}

/**
 * Permanent: deletes a member's profile, sign-in account and invitation, and takes them off every card.
 * What they wrote (tasks, comments, journal) stays and shows as "Former member". Members only, mentors and
 * admins only, and the caller must retype the name. A school account can sign in again afterwards and
 * rejoin as a new member; use Remove access to keep someone out.
 */
export async function deleteUser(actor: Actor, uid: string, confirmName: string): Promise<void> {
  assertCan(actor.role, "user:manage", actor.admin);
  if (uid === actor.uid) throw new ConflictError("You cannot delete your own account.");
  const ref = col("users").doc(uid);
  const snap = await ref.get();
  if (!snap.exists) throw new NotFoundError("User");
  if (snap.get("role") !== "member") throw new ForbiddenError("Only members can be deleted. Change their role to member first.");
  const name: string = snap.get("displayName");
  if (confirmName.trim() !== name) throw new ValidationError("Type the name exactly to confirm", { confirmName: "Name does not match" });

  const [assigned, legacy] = await Promise.all([
    col("tasks").where("assigneeIds", "array-contains", uid).select().get(),
    col("tasks").where("assigneeId", "==", uid).select().get(),
  ]);
  for (const group of chunk([...assigned.docs, ...legacy.docs])) {
    const batch = db().batch();
    for (const d of group) batch.update(d.ref, { assigneeIds: FieldValue.arrayRemove(uid), assigneeId: FieldValue.delete() });
    await batch.commit();
  }
  const batch = db().batch();
  batch.delete(ref);
  const email = snap.get("email");
  if (typeof email === "string" && email) batch.delete(col("invitations").doc(email.toLowerCase()));
  audit(batch, actor, "user.delete", "user", uid, `Deleted ${name} (${email})`);
  await batch.commit();
  await adminAuth()
    .deleteUser(uid)
    .catch((e: { code?: string }) => {
      if (e.code !== "auth/user-not-found") throw e;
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
