"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { columnAt, slotIndex } from "@/lib/board";

/**
 * Pointer-based card dragging for mouse, pen and touch. The browser's own drag and drop is unreliable
 * here: it cancels when the dragged element re-renders, never fires on phones, and drops its end event
 * when the source changes, which left cards hidden. This keeps the source card mounted, draws a ghost
 * that follows the pointer, and reports the drop slot as { column, index among the other cards }.
 *
 * Mouse starts a drag after a 4px move. Touch starts after holding still for 200ms, so a swipe still
 * scrolls the board.
 */
export type DragState = { id: string; column: number; index: number; width: number; height: number };

const MOUSE_SLOP = 4;
const TOUCH_SLOP = 8;
const TOUCH_DELAY = 200;
const EDGE = 56;

export function useBoardDrag({
  boardRef,
  enabled,
  onDrop,
}: {
  boardRef: RefObject<HTMLElement | null>;
  enabled: boolean;
  onDrop: (id: string, column: number, index: number) => void;
}) {
  const [drag, setDrag] = useState<DragState | null>(null);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const onDropRef = useRef(onDrop);
  useEffect(() => {
    onDropRef.current = onDrop;
  });
  const activeRef = useRef(false);
  useEffect(() => () => cleanupRef.current?.(), []);
  // Registered up front, not when a drag starts: iOS only honours preventDefault from listeners that exist before the touch begins.
  useEffect(() => {
    const block = (ev: TouchEvent) => activeRef.current && ev.cancelable && ev.preventDefault();
    document.addEventListener("touchmove", block, { passive: false });
    return () => document.removeEventListener("touchmove", block);
  }, []);

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>, id: string) => {
    if (!enabled || e.button !== 0 || cleanupRef.current) return;
    if ((e.target as HTMLElement).closest("[data-no-drag]")) return;
    const card = e.currentTarget;
    const rect = card.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY };
    const offset = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    const touch = e.pointerType !== "mouse";
    const pointerId = e.pointerId;
    let active = false;
    let current: DragState | null = null;
    let pos = { ...start };
    let frame = 0;
    let holdTimer: ReturnType<typeof setTimeout> | undefined;

    const columns = () => [...(boardRef.current?.querySelectorAll<HTMLElement>("[data-column]") ?? [])];

    const place = () => {
      const g = ghostRef.current;
      if (g) g.style.transform = `translate(${pos.x - offset.x}px, ${pos.y - offset.y}px) rotate(2deg)`;
    };

    const hitTest = () => {
      if (!current) return;
      const cols = columns();
      const c = columnAt(
        cols.map((el) => el.getBoundingClientRect()),
        pos.x,
      );
      if (c === -1) return;
      const cards = [...cols[c].querySelectorAll<HTMLElement>("li[data-task-id]:not([data-dragging])")].map((el) => el.getBoundingClientRect());
      const index = slotIndex(cards, pos.y);
      if (current.column !== c || current.index !== index) {
        current = { ...current, column: c, index };
        setDrag(current);
      }
    };

    // Scrolls the board sideways and the column up or down while the pointer sits near an edge.
    const autoScroll = () => {
      frame = requestAnimationFrame(autoScroll);
      const board = boardRef.current;
      if (!board) return;
      const r = board.getBoundingClientRect();
      const speed = (d: number) => Math.ceil(((EDGE - d) / EDGE) * 14);
      if (pos.x < r.left + EDGE) board.scrollLeft -= speed(pos.x - r.left);
      else if (pos.x > r.right - EDGE) board.scrollLeft += speed(r.right - pos.x);
      const list = current ? columns()[current.column]?.querySelector<HTMLElement>("ul") : null;
      if (list) {
        const lr = list.getBoundingClientRect();
        if (pos.y < lr.top + EDGE && pos.y > lr.top - EDGE) list.scrollTop -= speed(Math.max(0, pos.y - lr.top));
        else if (pos.y > lr.bottom - EDGE && pos.y < lr.bottom + EDGE) list.scrollTop += speed(Math.max(0, lr.bottom - pos.y));
      }
      hitTest();
    };

    const activate = () => {
      active = true;
      activeRef.current = true;
      const col = card.closest<HTMLElement>("[data-column]");
      const column = col ? columns().indexOf(col) : 0;
      current = { id, column, index: 0, width: rect.width, height: rect.height };
      setDrag(current);
      document.body.classList.add("dragging-card");
      window.dispatchEvent(new Event("board-drag-start"));
      navigator.vibrate?.(10);
      hitTest();
      requestAnimationFrame(place);
      frame = requestAnimationFrame(autoScroll);
    };

    const moveTo = (x: number, y: number) => {
      pos = { x, y };
      const dist = Math.hypot(pos.x - start.x, pos.y - start.y);
      if (!active) {
        if (touch) {
          if (dist > TOUCH_SLOP) finish(false); // a swipe: let the page scroll
        } else if (dist > MOUSE_SLOP) activate();
        return;
      }
      place();
      hitTest();
    };
    const move = (ev: PointerEvent) => ev.pointerId === pointerId && moveTo(ev.clientX, ev.clientY);
    // Touch events keep arriving even when the browser cancels the pointer to scroll (it may, during a fling),
    // so an active touch drag follows them instead and ends on touchend.
    const touchMove = (ev: TouchEvent) => active && ev.touches[0] && moveTo(ev.touches[0].clientX, ev.touches[0].clientY);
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
      // The pointer is released over some element; swallow the click it would cause so no card opens.
      const swallow = (ev: Event) => {
        ev.stopPropagation();
        ev.preventDefault();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
      if (drop) hitTest();
      const result = current;
      setDrag(null);
      window.dispatchEvent(new Event("board-drag-end"));
      if (drop && result) onDropRef.current(result.id, result.column, result.index);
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
