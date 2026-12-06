"use client";

import { ChevronRight, Folder, Lock } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { cn } from "@/components/ui/cn";
import { formatDate } from "@/lib/dates";
import { VISIBILITY_LABELS, type JournalEntry } from "@/lib/domain";
import { NewEntryButton } from "./new-entry-button";

/** Folders first (A to Z, newest entry first inside), then loose entries by month. Hidden on small screens while an entry is open. */
export function JournalList({ entries, canWrite }: { entries: JournalEntry[]; canWrite: boolean }) {
  const pathname = usePathname();
  const [closed, setClosed] = useState<string[]>([]);
  if (entries.length === 0) return null;
  const folders = new Map<string, JournalEntry[]>();
  const months = new Map<string, JournalEntry[]>();
  for (const e of entries) {
    const [map, key] = e.folder ? [folders, e.folder] : [months, formatDate(`${e.date.slice(0, 7)}-01`, "month")];
    map.set(key, [...(map.get(key) ?? []), e]);
  }
  const inEntry = pathname !== "/journal";

  const list = (items: JournalEntry[]) => (
    <ul>
      {items.map((e) => {
        const active = pathname === `/journal/${e.id}`;
        return (
          <li key={e.id}>
            <Link
              href={`/journal/${e.id}`}
              aria-current={active ? "page" : undefined}
              className={cn("mx-2 flex flex-col rounded-md px-2 py-1.5", active ? "bg-active" : "hover:bg-hover")}
            >
              <span className="flex items-center gap-1.5">
                <span className={cn("truncate text-sm", !e.title && "text-fg-3")}>{e.title || "Untitled"}</span>
                {e.visibleTo !== "member" && (
                  <Lock className="size-3 shrink-0 text-fg-3" aria-label={VISIBILITY_LABELS[e.visibleTo]} role="img" />
                )}
              </span>
              <span className="text-xs text-fg-3">{formatDate(e.date, "weekday")}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );

  return (
    <nav
      aria-label="Journal entries"
      className={cn(
        "scroll-quiet w-full shrink-0 overflow-y-auto border-r border-line md:sticky md:top-12 md:block md:h-[calc(100dvh-3rem)] md:w-64",
        inEntry && "hidden",
      )}
    >
      {folders.size > 0 && (
        <div className="py-2">
          {[...folders]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([name, items]) => {
              const open = !closed.includes(name);
              return (
                <div key={name} className="group/folder">
                  <div className="mx-2 flex items-center gap-1 rounded-md pr-1 hover:bg-hover">
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setClosed((c) => (open ? [...c, name] : c.filter((x) => x !== name)))}
                      className="flex min-w-0 flex-1 items-center gap-1.5 px-1 py-1.5 text-sm font-medium"
                    >
                      <ChevronRight className={cn("size-3.5 shrink-0 text-fg-3 transition-transform", open && "rotate-90")} />
                      <Folder className="size-3.5 shrink-0 text-fg-3" />
                      <span className="truncate">{name}</span>
                      <span className="tabular text-xs font-normal text-fg-3">{items.length}</span>
                    </button>
                    {canWrite && <NewEntryButton folder={name} />}
                  </div>
                  {open && <div className="pl-4">{list(items)}</div>}
                </div>
              );
            })}
        </div>
      )}
      {[...months].map(([month, items]) => (
        <div key={month} className="py-2">
          <p className="px-4 pb-1 text-2xs font-semibold tracking-wide text-fg-3 uppercase">{month}</p>
          {list(items)}
        </div>
      ))}
    </nav>
  );
}
