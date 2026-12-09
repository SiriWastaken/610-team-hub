import { adminAuth } from "@/server/firebase-admin";
import { ensureJournalDoc } from "@/server/services/journal-doc";
import { getSessionUser } from "@/server/session";

/**
 * Lets the browser open the entry's live document: makes sure it exists, and returns a sign-in token for
 * Firestore, which the rules check. The `admin` claim covers ADMIN_EMAILS admins, whom the rules cannot know.
 */
export async function POST(_: Request, { params }: RouteContext<"/api/journal/[id]/session">) {
  const user = await getSessionUser();
  if (!user) return new Response(null, { status: 401 });
  try {
    await ensureJournalDoc(user.actor, (await params).id);
  } catch {
    return new Response(null, { status: 404 });
  }
  const token = await adminAuth().createCustomToken(user.actor.uid, { admin: user.actor.admin });
  return Response.json({ token }, { headers: { "Cache-Control": "no-store" } });
}
