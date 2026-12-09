import { NextResponse } from "next/server";
import { z } from "zod";
import { isEmulatorMode } from "@/server/firebase-admin";
import { devEmail } from "@/server/dev-account";
import { isSameOrigin } from "@/server/request-guard";
import { createSession, SESSION_COOKIE, sessionCookieOptions } from "@/server/session";
import { APP_NAME } from "@/lib/brand";

const body = z.object({
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{1,32}$/),
  password: z.string().min(1).max(128),
});

/**
 * Local testing sign-in against the Firebase Auth Emulator. Returns 404 unless the server runs in
 * development with FIREBASE_AUTH_EMULATOR_HOST set, so it cannot exist in a production deployment.
 * The password is checked by the emulator, never compared or logged here.
 */
export async function POST(request: Request) {
  if (!isEmulatorMode()) return new NextResponse(null, { status: 404 });
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a username and password." }, { status: 400 });

  const res = await fetch(
    `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=emulator`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: devEmail(parsed.data.username), password: parsed.data.password, returnSecureToken: true }),
    },
  ).catch(() => null);
  if (!res) return NextResponse.json({ error: "The Auth emulator is not running. Start it with npm run dev." }, { status: 503 });
  if (!res.ok) return NextResponse.json({ error: "Incorrect username or password." }, { status: 401 });
  const { idToken } = (await res.json()) as { idToken: string };

  const session = await createSession(idToken);
  if (!session.ok) return NextResponse.json({ error: `This account has no ${APP_NAME} access. Run npm run seed.` }, { status: 403 });
  const out = NextResponse.json({ ok: true });
  out.cookies.set(SESSION_COOKIE, session.cookie, sessionCookieOptions(session.maxAge));
  return out;
}
