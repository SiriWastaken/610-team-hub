"use client";

import { addDoc, Bytes, collection, onSnapshot, serverTimestamp } from "firebase/firestore";
import * as Y from "yjs";
import { clientFirestore } from "@/lib/firebase-client";

/** Marks changes that came from other people, so they are not sent back. */
const REMOTE = Symbol("remote");
/** Typing is sent in batches at most this often (each batch is one Firestore write); the first change after a pause goes out at once. */
const SEND_MS = 600;
/** Past this many stored updates, opening the entry merges them into one. */
const COMPACT_AT = 40;

export type LiveStatus = "connecting" | "live" | "saving" | "offline";

/** A short reason for the person to read out when live editing cannot start, e.g. "permission-denied". */
const why = (e: unknown) => (e as { code?: string })?.code ?? (e as Error)?.message ?? "unknown";

/**
 * Keeps `doc` in step with the entry's updates in Firestore: every update anyone appends is applied here,
 * and edits made here are appended in small batches. Updates combine in any order, so there are no
 * conflicts to resolve. Returns a function that disconnects, and whether anything is still unsent.
 */
export function connectLiveDoc(entryId: string, doc: Y.Doc, onStatus: (s: LiveStatus, reason?: string) => void) {
  let closed = false;
  let pending: Uint8Array[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastSent = 0;
  let send: () => Promise<void> = async () => {};

  const onUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === REMOTE) return;
    pending.push(update);
    onStatus("saving");
    clearTimeout(timer);
    timer = setTimeout(() => void send(), Math.max(80, SEND_MS - (Date.now() - lastSent)));
  };
  const onHide = () => document.visibilityState === "hidden" && void send();
  doc.on("update", onUpdate);
  document.addEventListener("visibilitychange", onHide);
  window.addEventListener("pagehide", onHide);

  let stop = () => {};
  void (async () => {
    try {
      const res = await fetch(`/api/journal/${entryId}/session`, { method: "POST" });
      if (!res.ok) throw new Error(`session ${res.status}`);
      const { db, uid } = await clientFirestore(((await res.json()) as { token: string }).token);
      if (closed) return;
      const updates = collection(db, "journal", entryId, "ydoc");
      send = async () => {
        clearTimeout(timer);
        if (!pending.length) return;
        const batch = pending;
        pending = [];
        lastSent = Date.now();
        try {
          await addDoc(updates, { u: Bytes.fromUint8Array(Y.mergeUpdates(batch)), by: uid, at: serverTimestamp() });
          if (!pending.length) onStatus("live");
        } catch (e) {
          console.error("Live journal: sending failed", e);
          pending = [...batch, ...pending];
          onStatus("offline");
          timer = setTimeout(() => void send(), 3000);
        }
      };
      if (pending.length) void send();
      let first = true;
      // Metadata changes are included so the "confirmed by the server" event arrives even when nothing new
      // does: reopening an entry first answers from the browser's cache, and would otherwise never finish.
      stop = onSnapshot(
        updates,
        { includeMetadataChanges: true },
        (snap) => {
          for (const change of snap.docChanges())
            if (change.type === "added" && !change.doc.metadata.hasPendingWrites) Y.applyUpdate(doc, change.doc.get("u").toUint8Array(), REMOTE);
          // Nothing is shown until the stored document has arrived, or typing could start from an empty page.
          if (snap.metadata.fromCache) return;
          if (first && snap.size > COMPACT_AT) void fetch(`/api/journal/${entryId}/compact`, { method: "POST" }).catch(() => {});
          if (first) onStatus(pending.length ? "saving" : "live");
          first = false;
        },
        (e) => {
          console.error("Live journal: reading updates failed", e);
          onStatus("offline", why(e));
        },
      );
    } catch (e) {
      console.error("Live journal: could not connect", e);
      if (!closed) onStatus("offline", why(e));
    }
  })();

  return {
    hasUnsent: () => pending.length > 0,
    close() {
      closed = true;
      void send();
      stop();
      clearTimeout(timer);
      doc.off("update", onUpdate);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
    },
  };
}
