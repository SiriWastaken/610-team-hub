import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { Actor, UserProfile } from "@/lib/domain";
import { isAdminEmail } from "./admins";
import { col, toUser } from "./collections";
import { adminAuth } from "./firebase-admin";
import { resolveSignIn } from "./services/users";

export const SESSION_COOKIE = "__session";
const SESSION_DAYS = 5;

export class UnauthorizedError extends Error {
  constructor() {
    super("Your session has expired. Sign in again.");
    this.name = "UnauthorizedError";
  }
}

export interface SessionUser {
  profile: UserProfile;
  actor: Actor;
}

/** Verifies the session cookie and loads the user's current role. Role changes apply on the next request. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const value = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!value) return null;
  try {
    const decoded = await adminAuth().verifySessionCookie(value);
    const snap = await col("users").doc(decoded.uid).get();
    if (!snap.exists) return null;
    const profile = toUser(snap);
    if (profile.disabled) return null;
    return { profile, actor: { uid: profile.uid, role: profile.role, displayName: profile.displayName, admin: isAdminEmail(profile.email) } };
  } catch {
    return null;
  }
});

/** For pages and layouts: redirect to sign-in when there is no valid session. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}

/** For server actions: throw so the action returns an error instead of a redirect mid-mutation. */
export async function requireActor(): Promise<Actor> {
  const user = await getSessionUser();
  if (!user) throw new UnauthorizedError();
  return user.actor;
}

export type CreateSessionResult = { ok: true; cookie: string; maxAge: number } | { ok: false; reason: "no-access" | "stale" };

/** Exchange a fresh Firebase ID token for a long-lived httpOnly session cookie. */
export async function createSession(idToken: string): Promise<CreateSessionResult> {
  const decoded = await adminAuth().verifyIdToken(idToken);
  // Only accept tokens minted by a sign-in that just happened, per Firebase's session cookie guidance.
  if (Date.now() / 1000 - decoded.auth_time > 5 * 60) return { ok: false, reason: "stale" };
  const profile = await resolveSignIn({
    uid: decoded.uid,
    email: decoded.email,
    emailVerified: decoded.email_verified === true,
    name: typeof decoded.name === "string" ? decoded.name : undefined,
    picture: decoded.picture,
  });
  if (!profile) return { ok: false, reason: "no-access" };
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  const cookie = await adminAuth().createSessionCookie(idToken, { expiresIn: maxAge * 1000 });
  return { ok: true, cookie, maxAge };
}

export const sessionCookieOptions = (maxAge: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge,
});
