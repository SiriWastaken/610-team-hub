"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { moveTo } from "@/lib/gantt";

/**
 * Drags timeline rows up and down within their project, like cards on the board (see board-drag.ts):
 * pointer events for mouse, pen and touch, a 4px move to start with a mouse and a 200ms hold on touch so a
 * swipe still scrolls. While dragging, `drag.ids` is the group's order with the row at its new place, so
 * the timeline can lay itself out live and rows slide aside to show where the drop lands.
 */
export type RowDrag = { id: string; group: string; ids: string[] };

const MOUSE_SLOP = 4;
const TOUCH_SLOP = 8;
const TOUCH_DELAY = 200;
const EDGE = 48;

export function useRowDrag({
  scrollRef,
  rowHeight,
  enabled,
  onDrop,
}: {
  scrollRef: RefObject<HTMLElement | null>;
  rowHeight: number;
  enabled: boolean;
  onDrop: (ids: string[]) => void;
}) {
  const [drag, setDrag] = useState<RowDrag | null>(null);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const activeRef = useRef(false);
  const onDropRef = useRef(onDrop);
  useEffect(() => {
    onDropRef.current = onDrop;
  });
  useEffect(() => () => cleanupRef.current?.(), []);
  // Registered up front: iOS only honours preventDefault from listeners that exist before the touch begins.
  useEffect(() => {
    const block = (ev: TouchEvent) => activeRef.current && ev.cancelable && ev.preventDefault();
    document.addEventListener("touchmove", block, { passive: false });
    return () => document.removeEventListener("touchmove", block);
  }, []);

  /** `header` is the group's header row; the group's rows sit right below it. */
  const onPointerDown = (e: ReactPointerEvent<HTMLElement>, id: string, group: string, ids: string[], header: () => HTMLElement | null) => {
    if (!enabled || e.button !== 0 || cleanupRef.current) return;
    if ((e.target as HTMLElement).closest("[data-no-drag]")) return;
    const row = e.currentTarget;
    const rect = row.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY };
    const offsetY = e.clientY - rect.top;
    const touch = e.pointerType !== "mouse";
    const pointerId = e.pointerId;
    let active = false;
    let current: RowDrag | null = null;
    let y = start.y;
    let frame = 0;
    let holdTimer: ReturnType<typeof setTimeout> | undefined;

    const place = () => {
      const g = ghostRef.current;
      if (g) g.style.transform = `translate(${rect.left}px, ${y - offsetY}px)`;
    };
    const hitTest = () => {
      const top = header()?.getBoundingClientRect().bottom;
      if (!current || top === undefined) return;
      const index = Math.max(0, Math.min(ids.length - 1, Math.floor((y - offsetY + rowHeight / 2 - top) / rowHeight)));
      const next = moveTo(ids, id, index);
      if (next.join() !== current.ids.join()) {
        current = { ...current, ids: next };
        setDrag(current);
      }
    };
    const autoScroll = () => {
      frame = requestAnimationFrame(autoScroll);
      const el = scrollRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const speed = (d: number) => Math.ceil(((EDGE - Math.max(0, d)) / EDGE) * 12);
      if (y < r.top + EDGE) el.scrollTop -= speed(y - r.top);
      else if (y > r.bottom - EDGE) el.scrollTop += speed(r.bottom - y);
      hitTest();
    };
    const activate = () => {
      active = true;
      activeRef.current = true;
      current = { id, group, ids };
      setDrag(current);
      document.body.classList.add("dragging-card");
      navigator.vibrate?.(10);
      requestAnimationFrame(place);
      frame = requestAnimationFrame(autoScroll);
    };
    const follow = (x: number, ny: number) => {
      y = ny;
      if (!active) {
        const dist = Math.hypot(x - start.x, ny - start.y);
        if (touch) {
          if (dist > TOUCH_SLOP) finish(false);
        } else if (dist > MOUSE_SLOP) activate();
        return;
      }
      place();
      hitTest();
    };
    const move = (ev: PointerEvent) => ev.pointerId === pointerId && follow(ev.clientX, ev.clientY);
    const touchMove = (ev: TouchEvent) => active && ev.touches[0] && follow(ev.touches[0].clientX, ev.touches[0].clientY);
    const touchEnd = () => active && finish(true);
    const blockMenu = (ev: Event) => ev.preventDefault();
    const onKey = (ev: KeyboardEvent) => ev.key === "Escape" && finish(false);

    function finish(drop: boolean) {
      clearTimeout(holdTimer);
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("contextmenu", blockMenu);
      window.removeEventListener("touchmove", touchMove);
      window.removeEventListener("touchend", touchEnd);
      window.removeEventListener("touchcancel", touchEnd);
      cleanupRef.current = null;
      activeRef.current = false;
      if (!active) return;
      document.body.classList.remove("dragging-card");
      // The release lands on some element; swallow the click it would cause so no task opens.
      const swallow = (ev: Event) => {
        ev.stopPropagation();
        ev.preventDefault();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
      const result = current;
      setDrag(null);
      if (drop && result && result.ids.join() !== ids.join()) onDropRef.current(result.ids);
    }
    const up = (ev: PointerEvent) => ev.pointerId === pointerId && finish(true);
    const cancel = (ev: PointerEvent) => ev.pointerId === pointerId && !(touch && active) && finish(false);

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", onKey);
    if (touch) {
      window.addEventListener("contextmenu", blockMenu);
      window.addEventListener("touchmove", touchMove);
      window.addEventListener("touchend", touchEnd);
      window.addEventListener("touchcancel", touchEnd);
      holdTimer = setTimeout(activate, TOUCH_DELAY);
    }
    cleanupRef.current = () => finish(false);
  };

  return { drag, ghostRef, onPointerDown };
}
