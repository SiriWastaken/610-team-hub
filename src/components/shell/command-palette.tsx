"use client";

import { CornerDownLeft, Plus, Shield } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { StatusIcon, SubteamDot } from "@/components/ui/icons";
import { useTaskDialog } from "@/features/tasks/task-dialog";
import { useNavState } from "./nav-state";
import { NAV } from "./sidebar";
import { useCan, useWorkspace } from "./workspace";

interface Item {
  key: string;
  label: string;
  href?: string;
  run?: () => void;
  icon: ReactNode;
  group: string;
}

/** ⌘K / Ctrl+K: jump to a page, a subteam board or any task by title, or start a new task. */
export function CommandPalette() {
  const { subteams, tasks } = useWorkspace();
  const isMentor = useCan("user:manage");
  const canCreate = useCan("task:create");
  const { openTask, newTask } = useTaskDialog();
  const { paletteOpen, setPaletteOpen } = useNavState();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);

  const items = useMemo<Item[]>(
    () => [
      ...(canCreate ? [{ key: "new-task", label: "New task", run: () => newTask(), icon: <Plus className="size-4" />, group: "Create" }] : []),
      ...NAV.map(({ href, label, icon: Icon }) => ({ key: href, href, label, icon: <Icon className="size-4" />, group: "Go to" })),
      ...(isMentor ? [{ key: "/admin", href: "/admin", label: "Admin", icon: <Shield className="size-4" />, group: "Go to" }] : []),
      ...subteams.map((s) => ({ key: s.id, href: `/subteams/${s.id}`, label: s.name, icon: <SubteamDot color={s.color} className="mx-1" />, group: "Subteams" })),
    ],
    [subteams, isMentor, canCreate, newTask],
  );
  const q = query.trim().toLowerCase();
  const taskResults: Item[] = q
    ? tasks
        .filter((t) => t.title.toLowerCase().includes(q))
        .sort((a, b) => Number(a.status === "completed") - Number(b.status === "completed"))
        .slice(0, 8)
        .map((t) => ({ key: `task-${t.id}`, label: t.title, run: () => openTask(t.id), icon: <StatusIcon status={t.status} />, group: "Task" }))
    : [];
  const results = [...items.filter((i) => i.label.toLowerCase().includes(q)), ...taskResults];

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
    // After the Enter key finishes: a dialog opened mid-keystroke would take the rest of it on its Close button.
    if (item.run) setTimeout(item.run);
    else if (item.href) router.push(item.href);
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
        placeholder="Jump to a page, subteam or task"
        aria-label="Search pages and subteams"
        className="h-11 w-full border-b border-line bg-transparent px-4 text-base outline-none placeholder:text-fg-3 focus-visible:outline-none"
      />
      <ul className="scroll-quiet max-h-80 overflow-y-auto p-1.5" role="listbox">
        {results.map((item, i) => (
          <li key={item.key} role="option" aria-selected={i === index}>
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
              <span className="truncate">{item.label}</span>
              <span className="ml-auto shrink-0 text-xs text-fg-3">{i === index ? <CornerDownLeft className="size-3.5" /> : item.group}</span>
            </button>
          </li>
        ))}
        {results.length === 0 && <li className="px-2.5 py-6 text-center text-sm text-fg-3">No matches</li>}
      </ul>
    </dialog>
  );
}
