"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const CHANNEL = "team-hub-live";
const DEBOUNCE_MS = 120;
/** If no update arrived for this long, a tab coming back into view refreshes anyway, in case the stream was cut. */
const STALE_MS = 60_000;

/**
 * Refreshes server data when anyone changes something, usually within half a second.
 *
 * One tab per browser holds the Server-Sent Events stream (a Web Lock picks it; the next tab takes over
 * when it closes) and passes each change to the other tabs, so many open tabs never use up the
 * browser's six connections per site. Bursts of changes become one refresh, and drags are never
 * re-rendered mid-move.
 */
export function LiveUpdates() {
  const router = useRouter();
  useEffect(() => {
    const channel = "BroadcastChannel" in window ? new BroadcastChannel(CHANNEL) : null;
    const stop = new AbortController();
    let source: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending = false;
    let dragging = false;
    let lastRefresh = Date.now();

    const run = () => {
      lastRefresh = Date.now();
      router.refresh();
    };
    // Open editors hear of a change at once and fetch just what changed; the page refresh follows.
    const refresh = (name?: string) => {
      if (name === "journal") window.dispatchEvent(new Event("journal-changed"));
      if (document.hidden || dragging) return void (pending = true);
      clearTimeout(timer);
      timer = setTimeout(() => (dragging ? (pending = true) : run()), DEBOUNCE_MS);
    };
    const onVisible = () => {
      if (document.hidden) return;
      if (pending || Date.now() - lastRefresh > STALE_MS) {
        pending = false;
        run();
      }
    };
    const onDragStart = () => (dragging = true);
    const onDragEnd = () => {
      dragging = false;
      onVisible();
    };

    const listen = () => {
      source = new EventSource("/api/realtime");
      source.onmessage = (e) => {
        channel?.postMessage(e.data);
        refresh(e.data);
      };
      // After a reconnect, catch up on anything missed while the stream was down.
      source.onopen = () => Date.now() - lastRefresh > 2000 && refresh();
    };
    if (channel && navigator.locks) {
      channel.onmessage = (e) => refresh(e.data);
      // Held until this tab closes; then the browser hands the lock, and the stream, to another tab.
      navigator.locks
        .request(CHANNEL, { signal: stop.signal }, () => {
          // The lock can be granted just after this component unmounted (React runs effects twice in
          // development); a stream opened then would hold the lock forever on a closed channel.
          if (stop.signal.aborted) return;
          listen();
          return new Promise<void>((resolve) => stop.signal.addEventListener("abort", () => resolve()));
        })
        .catch(() => {});
    } else listen();

    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener("online", run);
    window.addEventListener("board-drag-start", onDragStart);
    window.addEventListener("board-drag-end", onDragEnd);
    return () => {
      stop.abort();
      source?.close();
      channel?.close();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("online", run);
      window.removeEventListener("board-drag-start", onDragStart);
      window.removeEventListener("board-drag-end", onDragEnd);
    };
  }, [router]);
  return null;
}
