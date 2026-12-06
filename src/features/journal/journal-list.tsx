"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui/cn";
import { formatDate } from "@/lib/dates";
import type { JournalEntry } from "@/lib/domain";

/** Entries grouped by month, newest first. Hidden on small screens while an entry is open. */
export function JournalList({ entries }: { entries: JournalEntry[] }) {
  const pathname = usePathname();
  if (entries.length === 0) return null;
  const groups = new Map<string, JournalEntry[]>();
  for (const e of entries) {
    const key = formatDate(`${e.date.slice(0, 7)}-01`, "month");
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  const inEntry = pathname !== "/journal";
  return (
    <nav
      aria-label="Journal entries"
      className={cn(
        "scroll-quiet w-full shrink-0 overflow-y-auto border-r border-line md:sticky md:top-12 md:block md:h-[calc(100dvh-3rem)] md:w-64",
        inEntry && "hidden",
      )}
    >
      {[...groups].map(([month, list]) => (
        <div key={month} className="py-2">
          <p className="px-4 pb-1 text-2xs font-semibold tracking-wide text-fg-3 uppercase">{month}</p>
          <ul>
            {list.map((e) => {
              const active = pathname === `/journal/${e.id}`;
              return (
                <li key={e.id}>
                  <Link
                    href={`/journal/${e.id}`}
                    aria-current={active ? "page" : undefined}
                    className={cn("mx-2 flex flex-col rounded-md px-2 py-1.5", active ? "bg-active" : "hover:bg-hover")}
                  >
                    <span className={cn("truncate text-sm", !e.title && "text-fg-3")}>{e.title || "Untitled"}</span>
                    <span className="text-xs text-fg-3">{formatDate(e.date, "weekday")}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
