"use client";

import { autoUpdate, computePosition, flip, offset, shift, type Placement, type VirtualElement } from "@floating-ui/dom";
import { useEffect, useRef, useState, type HTMLAttributes, type ReactNode, type Ref } from "react";
import { cn } from "./cn";

/**
 * A floating panel on the browser's own popover layer: it sits above dialogs, closes on Escape or a click
 * outside, and only that closes. Open it with a button carrying `popoverTarget={id}`, or call showPopover().
 * Rendered in place, so inside a modal dialog it stays part of the dialog and can be used.
 */
export function Popover({
  id,
  anchor,
  placement = "bottom-start",
  onToggle,
  className,
  children,
  ref,
  ...rest
}: {
  id: string;
  /** What it lines up with: the trigger, or a point such as where a right-click happened. */
  anchor: () => Element | VirtualElement | null;
  placement?: Placement;
  onToggle?: (open: boolean) => void;
  children: ReactNode | ((close: () => void) => ReactNode);
  ref?: Ref<HTMLDivElement>;
} & Omit<HTMLAttributes<HTMLDivElement>, "children" | "onToggle">) {
  const own = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [live] = useState(() => ({ anchor, onToggle }));
  useEffect(() => {
    Object.assign(live, { anchor, onToggle });
  });

  useEffect(() => {
    const el = own.current;
    if (!el) return;
    let stop = () => {};
    const toggle = (e: Event) => {
      const isOpen = (e as ToggleEvent).newState === "open";
      setOpen(isOpen);
      live.onToggle?.(isOpen);
      stop();
      const a = live.anchor();
      if (!isOpen || !a) return;
      // Hidden until placed, so it never flashes in the corner.
      el.style.visibility = "hidden";
      stop = autoUpdate(a, el, () =>
        computePosition(a, el, { strategy: "fixed", placement, middleware: [offset(6), flip(), shift({ padding: 8 })] }).then(({ x, y }) =>
          Object.assign(el.style, { left: `${x}px`, top: `${y}px`, visibility: "" }),
        ),
      );
    };
    el.addEventListener("toggle", toggle);
    return () => {
      el.removeEventListener("toggle", toggle);
      stop();
    };
  }, [live, placement]);

  const close = () => document.getElementById(id)?.hidePopover();
  return (
    <div
      {...rest}
      id={id}
      popover="auto"
      ref={(el) => {
        own.current = el;
        if (typeof ref === "function") ref(el);
        else if (ref) ref.current = el;
      }}
      className={cn("fixed inset-auto m-0 rounded-lg border border-line bg-surface p-1 text-sm text-fg shadow-pop", className)}
    >
      {open && (typeof children === "function" ? children(close) : children)}
    </div>
  );
}
