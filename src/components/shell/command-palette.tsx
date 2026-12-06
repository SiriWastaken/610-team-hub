"use client";

import { CornerDownLeft, Shield } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { SubteamDot } from "@/components/ui/icons";
import { useNavState } from "./nav-state";
import { NAV } from "./sidebar";
import { useCan, useWorkspace } from "./workspace";

interface Item {
  label: string;
  href: string;
  icon: ReactNode;
  group: string;
}

/** ⌘K / Ctrl+K quick navigation across pages and subteam boards. */
export function CommandPalette() {
  const { subteams } = useWorkspace();
  const isMentor = useCan("user:manage");
  const { paletteOpen, setPaletteOpen } = useNavState();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);

  const items = useMemo<Item[]>(
    () => [
      ...NAV.map(({ href, label, icon: Icon }) => ({ href, label, icon: <Icon className="size-4" />, group: "Go to" })),
      ...(isMentor ? [{ href: "/admin", label: "Admin", icon: <Shield className="size-4" />, group: "Go to" }] : []),
      ...subteams.map((s) => ({ href: `/subteams/${s.id}`, label: s.name, icon: <SubteamDot color={s.color} className="mx-1" />, group: "Subteams" })),
    ],
    [subteams, isMentor],
  );
  const results = items.filter((i) => i.label.toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setPaletteOpen]);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (paletteOpen && !d.open) {
      setQuery("");
      setIndex(0);
      d.showModal();
    }
    if (!paletteOpen && d.open) d.close();
  }, [paletteOpen]);

  function go(item: Item | undefined) {
    if (!item) return;
    setPaletteOpen(false);
    router.push(item.href);
  }

  return (
    <dialog
      ref={dialog}
      onClose={() => setPaletteOpen(false)}
      onClick={(e) => e.target === dialog.current && setPaletteOpen(false)}
      aria-label="Jump to"
      className="mx-auto mt-[12vh] w-[calc(100vw-24px)] max-w-md overflow-hidden rounded-xl border border-line bg-surface p-0 text-fg shadow-pop"
    >
      <input
        autoFocus
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setIndex(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setIndex((i) => Math.min(i + 1, results.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setIndex((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            go(results[index]);
          }
        }}
        placeholder="Jump to a page or subteam"
        aria-label="Search pages and subteams"
        className="h-11 w-full border-b border-line bg-transparent px-4 text-base outline-none placeholder:text-fg-3 focus-visible:outline-none"
      />
      <ul className="scroll-quiet max-h-80 overflow-y-auto p-1.5" role="listbox">
        {results.map((item, i) => (
          <li key={item.href} role="option" aria-selected={i === index}>
            <button
              type="button"
              onMouseMove={() => setIndex(i)}
              onClick={() => go(item)}
              className={cn(
                "flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm text-fg-2",
                i === index && "bg-hover text-fg",
              )}
            >
              <span className="text-fg-3">{item.icon}</span>
              {item.label}
              <span className="ml-auto text-xs text-fg-3">{i === index ? <CornerDownLeft className="size-3.5" /> : item.group}</span>
            </button>
          </li>
        ))}
        {results.length === 0 && <li className="px-2.5 py-6 text-center text-sm text-fg-3">No matches</li>}
      </ul>
    </dialog>
  );
}
