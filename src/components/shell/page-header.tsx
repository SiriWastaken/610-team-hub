"use client";

import { Menu } from "lucide-react";
import type { ReactNode } from "react";
import { NotificationsBell } from "./notifications";
import { useNavState } from "./nav-state";

/** Compact, sticky page header. Holds the mobile menu button so every page gets it for free. */
export function PageHeader({ title, icon, children, meta }: { title: ReactNode; icon?: ReactNode; children?: ReactNode; meta?: ReactNode }) {
  const { setOpen } = useNavState();
  return (
    <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 border-b border-line bg-canvas/90 px-3 backdrop-blur-sm md:px-5">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="-ml-1 grid size-8 place-items-center rounded-md text-fg-2 hover:bg-hover md:hidden"
        aria-label="Open navigation"
      >
        <Menu className="size-4" />
      </button>
      <div className="flex min-w-0 items-center gap-2">
        {icon && <span className="text-fg-3 [&_svg]:size-4">{icon}</span>}
        <h1 className="truncate text-sm font-semibold">{title}</h1>
        {meta && <span className="hidden truncate text-sm text-fg-3 sm:inline">{meta}</span>}
      </div>
      <div className="ml-auto flex items-center gap-1.5">
        {children}
        <NotificationsBell />
      </div>
    </header>
  );
}
