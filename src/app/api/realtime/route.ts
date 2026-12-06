import { subscribe } from "@/server/realtime";
import { getSessionUser } from "@/server/session";

/**
 * Server-Sent Events: tells signed-in browsers which collection changed, never the data itself.
 * Pages then re-fetch through the normal, authorized server render. EventSource reconnects on its own
 * when a host closes long requests.
 */
export async function GET(request: Request) {
  if (!(await getSessionUser())) return new Response(null, { status: 401 });
  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };
      // The padding gets past proxies and tunnels that hold back the first couple of kilobytes of a response.
      send(`:${" ".repeat(2048)}\nretry: 3000\n\n`);
      const unsubscribe = subscribe((name) => send(`data: ${name}\n\n`));
      // Comments keep proxies from closing an idle connection.
      const heartbeat = setInterval(() => send(": ping\n\n"), 25_000);
      cleanup = () => {
        clearInterval(heartbeat);
        unsubscribe();
        cleanup = () => {};
      };
      request.signal.addEventListener("abort", () => {
        cleanup();
        try {
          controller.close();
        } catch {}
      });
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
