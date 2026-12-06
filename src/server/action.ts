import "server-only";
import { revalidatePath } from "next/cache";
import type { Actor, ActionResult } from "@/lib/domain";
import { ForbiddenError } from "@/lib/permissions";
import { ValidationError } from "@/lib/validation";
import { ConflictError, NotFoundError } from "./services/common";
import { DiscordError } from "./services/discord";
import { requireActor, UnauthorizedError } from "./session";

const EXPECTED = [ForbiddenError, ValidationError, NotFoundError, ConflictError, UnauthorizedError, DiscordError];

/**
 * Wraps a server action: authenticates, runs the service, refreshes rendered data, and turns known
 * errors into messages. Unexpected errors are logged on the server and never sent to the browser.
 */
export async function runAction<T = null>(
  fn: (actor: Actor) => Promise<T>,
  { refresh = true }: { refresh?: boolean } = {},
): Promise<ActionResult<T>> {
  try {
    const data = await fn(await requireActor());
    // Small team, small data: refreshing every page is simpler than tracking which ones changed.
    if (refresh) revalidatePath("/", "layout");
    return { ok: true, data };
  } catch (e) {
    if (e instanceof ValidationError) return { ok: false, error: e.message, fieldErrors: e.fieldErrors };
    if (EXPECTED.some((C) => e instanceof C)) return { ok: false, error: (e as Error).message };
    console.error("Unexpected action error", e);
    return { ok: false, error: "Something went wrong on the server. Try again, and tell a mentor if it keeps happening." };
  }
}
