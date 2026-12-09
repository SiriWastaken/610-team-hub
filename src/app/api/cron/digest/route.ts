import { isCron } from "@/server/cron";
import { runDigest } from "@/server/discord-jobs";

export async function GET(request: Request) {
  if (!isCron(request)) return new Response("Unauthorized", { status: 401 });
  return Response.json({ posted: await runDigest() });
}
