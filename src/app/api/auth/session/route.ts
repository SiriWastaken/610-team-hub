import { NextResponse } from "next/server";
import { z } from "zod";
import { isSameOrigin } from "@/server/request-guard";
import { createSession, SESSION_COOKIE, sessionCookieOptions } from "@/server/session";

const body = z.object({ idToken: z.string().min(1).max(8192) });

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  try {
    const result = await createSession(parsed.data.idToken);
    if (!result.ok) return NextResponse.json({ error: result.reason }, { status: 403 });
    const res = NextResponse.json({ ok: true });
    res.cookies.set(SESSION_COOKIE, result.cookie, sessionCookieOptions(result.maxAge));
    return res;
  } catch {
    return NextResponse.json({ error: "invalid-token" }, { status: 401 });
  }
}

export async function DELETE(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", sessionCookieOptions(0));
  return res;
}
