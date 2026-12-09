import { compactJournalDoc } from "@/server/services/journal-doc";
import { getSessionUser } from "@/server/session";

export async function POST(_: Request, { params }: RouteContext<"/api/journal/[id]/compact">) {
  const user = await getSessionUser();
  if (!user) return new Response(null, { status: 401 });
  try {
    await compactJournalDoc(user.actor, (await params).id);
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 404 });
  }
}
