import "server-only";
import { col } from "./collections";

/** Collections whose changes should refresh open pages. Invitations and audit logs stay out (mentor-only). */
const WATCHED = ["tasks", "projects", "subteams", "events", "journal", "users", "notifications", "resources", "agendas", "agendaItems", "settings", "issues"] as const;
export type WatchedCollection = (typeof WATCHED)[number];

type Listener = (collection: WatchedCollection) => void;
const listeners = new Set<Listener>();
let unsubscribers: (() => void)[] | null = null;

// One Firestore listener per collection per server instance, shared by every open browser tab.
// ponytail: each instance re-reads whole collections when its listeners start; fine for one team, revisit past ~10k docs.
function start() {
  unsubscribers = WATCHED.map((name) => {
    let initial = true;
    return col(name).onSnapshot(
      () => {
        if (initial) return void (initial = false);
        for (const l of listeners) l(name);
      },
      (error) => {
        console.error(`realtime: ${name} listener failed`, error);
        stop(); // the next subscriber starts fresh listeners
      },
    );
  });
}

function stop() {
  unsubscribers?.forEach((u) => u());
  unsubscribers = null;
}

/** Calls `listener` with the collection name whenever a watched collection changes. Returns an unsubscribe. */
export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  if (!unsubscribers) start();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) stop();
  };
}
