import { getJournalEntry } from "@/server/queries";
import { getSessionUser } from "@/server/session";

/** One entry, for an open editor that just heard it changed: far lighter than re-rendering the whole page. */
export async function GET(_: Request, { params }: RouteContext<"/api/journal/[id]">) {
  const user = await getSessionUser();
  if (!user) return new Response(null, { status: 401 });
  const entry = await getJournalEntry(user.actor, (await params).id);
  return entry ? Response.json(entry, { headers: { "Cache-Control": "no-store" } }) : new Response(null, { status: 404 });
}
