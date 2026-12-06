import type { ReactNode } from "react";
import { cn } from "./cn";

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-grid h-[18px] min-w-[18px] place-items-center rounded border border-line-strong bg-surface px-1 font-sans text-2xs text-fg-3">
      {children}
    </kbd>
  );
}

/** Quiet empty state: text and an optional action, no illustration or card. */
export function EmptyState({ title, body, action, className }: { title: string; body?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-start gap-2 py-8", className)}>
      <p className="text-sm font-medium text-fg">{title}</p>
      {body && <p className="max-w-md text-sm text-fg-2">{body}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

export function SectionHeading({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex h-8 items-center justify-between gap-2">
      <h2 className="text-xs font-semibold tracking-wide text-fg-3 uppercase">{children}</h2>
      {action}
    </div>
  );
}
