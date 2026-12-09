import type { SubteamColor, TaskPriority, TaskStatus } from "@/lib/domain";
import { PRIORITY_LABELS, STATUS_LABELS } from "@/lib/domain";
import { cn } from "./cn";

/** Linear-style status glyphs drawn on a 14px grid so they align with text. */
export function StatusIcon({ status, className }: { status: TaskStatus; className?: string }) {
  const common = { width: 14, height: 14, viewBox: "0 0 14 14", className: cn("shrink-0", className), role: "img" as const };
  switch (status) {
    case "not_started":
      return (
        <svg {...common} aria-label={STATUS_LABELS[status]} className={cn(common.className, "text-fg-3")}>
          <circle cx="7" cy="7" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      );
    case "in_progress":
      return (
        <svg {...common} aria-label={STATUS_LABELS[status]} className={cn(common.className, "text-warning")}>
          <circle cx="7" cy="7" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M7 3.5a3.5 3.5 0 0 1 0 7z" fill="currentColor" />
        </svg>
      );
    case "blocked":
      return (
        <svg {...common} aria-label={STATUS_LABELS[status]} className={cn(common.className, "text-danger")}>
          <circle cx="7" cy="7" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M4.5 7h5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case "completed":
      return (
        <svg {...common} aria-label={STATUS_LABELS[status]} className={cn(common.className, "text-accent")}>
          <circle cx="7" cy="7" r="6.25" fill="currentColor" />
          <path d="M4.4 7.2 6.2 9l3.4-3.6" fill="none" stroke="var(--surface)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
  }
}

const BARS: Record<TaskPriority, number> = { low: 1, medium: 2, high: 3, urgent: 3 };
/** Urgency at a glance: red, orange, blue, grey. */
export const PRIORITY_TONE: Record<TaskPriority, string> = {
  urgent: "text-danger",
  high: "text-warning",
  medium: "text-(--sub-blue)",
  low: "text-fg-3",
};

export function PriorityIcon({ priority, className }: { priority: TaskPriority; className?: string }) {
  const filled = BARS[priority];
  // Urgent is not "more bars": a solid red square with an exclamation mark, so it never reads like High.
  if (priority === "urgent")
    return (
      <svg width="14" height="14" viewBox="0 0 14 14" role="img" aria-label={`${PRIORITY_LABELS[priority]} priority`} className={cn("shrink-0", PRIORITY_TONE[priority], className)}>
        <rect x="1" y="1" width="12" height="12" rx="3" fill="currentColor" />
        <path d="M7 3.8v3.9" stroke="var(--surface, #fff)" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="7" cy="10.1" r="0.95" fill="var(--surface, #fff)" />
      </svg>
    );
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      role="img"
      aria-label={`${PRIORITY_LABELS[priority]} priority`}
      className={cn("shrink-0", PRIORITY_TONE[priority], className)}
    >
      {[0, 1, 2].map((i) => (
        <rect
          key={i}
          x={2 + i * 4}
          y={9 - i * 3}
          width="2.5"
          height={3 + i * 3}
          rx="0.75"
          fill="currentColor"
          opacity={i < filled ? 1 : 0.22}
        />
      ))}
    </svg>
  );
}

const TAG_TONE: Record<TaskPriority, string> = {
  urgent: "bg-danger-soft text-danger",
  high: "bg-warning-soft text-warning",
  medium: "bg-(--sub-blue)/12 text-(--sub-blue)",
  low: "bg-hover text-fg-3",
};

/** Priority as a small coloured word, for lists with room for it. */
export function PriorityTag({ priority, className }: { priority: TaskPriority; className?: string }) {
  return (
    <span className={cn("shrink-0 rounded px-1.5 py-px text-2xs font-medium", TAG_TONE[priority], className)} title={`${PRIORITY_LABELS[priority]} priority`}>
      {PRIORITY_LABELS[priority]}
    </span>
  );
}

export function SubteamDot({ color, className }: { color: SubteamColor; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-2 shrink-0 rounded-[3px]", className)}
      style={{ background: `var(--sub-${color})` }}
    />
  );
}

export function Avatar({ name, photoURL, size = 20 }: { name: string; photoURL?: string | null; size?: number }) {
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  if (photoURL) {
    // eslint-disable-next-line @next/next/no-img-element -- tiny remote avatar; next/image config adds nothing here
    return <img src={photoURL} alt="" width={size} height={size} className="aspect-square shrink-0 rounded-full object-cover" style={{ width: size, height: size }} referrerPolicy="no-referrer" />;
  }
  return (
    <span
      aria-hidden
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4), letterSpacing: "0.02em" }}
      className="grid shrink-0 place-items-center rounded-full bg-active leading-none font-semibold text-fg-2"
    >
      {initials}
    </span>
  );
}

const LOGO_MASK = "url(/team-610-logo.svg) center / contain no-repeat";

/** The Team 610 logo (copied from the scouting app), painted in the text color so it shows in light and dark. */
export function Logo({ className }: { className?: string }) {
  return <span aria-hidden className={cn("block h-4 aspect-[822/458] shrink-0 bg-fg", className)} style={{ mask: LOGO_MASK, WebkitMask: LOGO_MASK }} />;
}
