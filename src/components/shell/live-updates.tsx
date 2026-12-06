"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Refreshes server data when someone else changes something. Bursts of changes become one refresh. */
export function LiveUpdates() {
  const router = useRouter();
  useEffect(() => {
    const source = new EventSource("/api/realtime");
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending = false;
    let dragging = false;
    const refresh = () => {
      if (document.hidden || dragging) return void (pending = true);
      clearTimeout(timer);
      timer = setTimeout(() => (dragging ? (pending = true) : router.refresh()), 400);
    };
    const onDragStart = () => (dragging = true);
    const onDragEnd = () => {
      dragging = false;
      onVisible();
    };
    const onVisible = () => {
      if (!document.hidden && pending) {
        pending = false;
        router.refresh();
      }
    };
    source.onmessage = refresh;
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("board-drag-start", onDragStart);
    window.addEventListener("board-drag-end", onDragEnd);
    return () => {
      window.removeEventListener("board-drag-start", onDragStart);
      window.removeEventListener("board-drag-end", onDragEnd);
      source.close();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router]);
  return null;
}
