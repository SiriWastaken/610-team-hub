"use client";

import { cn } from "@/components/ui/cn";
import { ISSUE_CATEGORIES, ISSUE_CATEGORY_LABELS, type IssueCategory } from "@/lib/issues";

export type Run = (fn: () => Promise<{ ok: boolean; error?: string }>) => void;
export type Robot = { id: string; name: string; archived: boolean };

export const toggle = <T,>(list: T[], item: T): T[] => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn("h-6 rounded-full border px-2.5 text-xs", active ? "border-accent bg-accent-soft font-medium text-accent-text" : "border-line text-fg-2 hover:bg-hover")}
    >
      {children}
    </button>
  );
}

/** The four problem types as toggles; any number can be on. */
export function CategoryChips({ value, onChange, label }: { value: IssueCategory[]; onChange: (next: IssueCategory[]) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {ISSUE_CATEGORIES.map((c) => (
        <Chip key={c} active={value.includes(c)} onClick={() => onChange(toggle(value, c))}>
          {ISSUE_CATEGORY_LABELS[c]}
        </Chip>
      ))}
    </div>
  );
}

/** Small read-only tags, as shown on a row. */
export function Tags({ categories }: { categories: IssueCategory[] }) {
  return categories.map((c) => (
    <span key={c} className="shrink-0 rounded bg-active px-1.5 py-px text-2xs font-medium text-fg-2">
      {ISSUE_CATEGORY_LABELS[c]}
    </span>
  ));
}
