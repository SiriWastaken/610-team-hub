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
    const refresh = () => {
      if (document.hidden) return void (pending = true);
      clearTimeout(timer);
      timer = setTimeout(() => router.refresh(), 400);
    };
    const onVisible = () => {
      if (!document.hidden && pending) {
        pending = false;
        router.refresh();
      }
    };
    source.onmessage = refresh;
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      source.close();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router]);
  return null;
}
