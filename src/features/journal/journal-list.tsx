"use client";

import { Check, ChevronRight, Folder, FolderPlus, Lock, Trash2, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { flushSync } from "react-dom";
import { useState, useTransition, type DragEvent, type MouseEvent } from "react";
import { createJournalAction, deleteJournalAction, moveJournalAction } from "@/app/actions";
import { useWorkspace } from "@/components/shell/workspace";
import { cn } from "@/components/ui/cn";
import { Select } from "@/components/ui/field";
import { Popover } from "@/components/ui/popover";
import { pointAt } from "@/features/tasks/card-menu";
import { useToast } from "@/components/ui/toast";
import { formatDate } from "@/lib/dates";
import { VISIBILITY_LABELS, type JournalEntry } from "@/lib/domain";
import { NewEntryButton } from "./new-entry-button";

const NEW_FOLDER = "__new";
const MENU_ID = "journal-menu";

type RowMenu = { entry: JournalEntry; anchor: ReturnType<typeof pointAt> };

/**
 * Folders first (A to Z, newest entry first inside), then loose entries by month. Hidden on small screens
 * while an entry is open. Tick entries (or Cmd/Ctrl-click, Shift-click for a range) and move them to a
 * folder from the bar that appears, or drag them onto a folder. A folder is made by naming it: from the
 * top, from the gap above any folder, or while moving entries. Right-click an entry to delete it or move it
 * to a folder without opening it.
 */
export function JournalList({ entries, canWrite }: { entries: JournalEntry[]; canWrite: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const toast = useToast();
  const { today } = useWorkspace();
  const [pending, start] = useTransition();
  const [closed, setClosed] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [anchor, setAnchor] = useState<string | null>(null);
  /** Where the folder name box is open: "top", or the name of the folder it sits above. */
  const [naming, setNaming] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string[]>([]);
  const [over, setOver] = useState<string | null>(null);
  const [menu, setMenu] = useState<RowMenu | null>(null);
  if (entries.length === 0) return null;

  const folders = new Map<string, JournalEntry[]>();
  const months = new Map<string, JournalEntry[]>();
  for (const e of entries) {
    const [map, key] = e.folder ? [folders, e.folder] : [months, formatDate(`${e.date.slice(0, 7)}-01`, "month")];
    map.set(key, [...(map.get(key) ?? []), e]);
  }
  const sortedFolders = [...folders].sort(([a], [b]) => a.localeCompare(b));
  // The order rows appear in, for Shift-click ranges.
  const order = [...sortedFolders.filter(([name]) => !closed.includes(name)).flatMap(([, items]) => items), ...[...months.values()].flat()].map((e) => e.id);
  const inEntry = pathname !== "/journal";

  function move(ids: string[], folder: string) {
    start(async () => {
      const r = await moveJournalAction(ids, folder);
      if (!r.ok) return toast(r.error, "error");
      toast(folder ? `Moved ${ids.length} to ${folder}` : `Took ${ids.length} out of their folder`);
      setSelected([]);
      setNaming(null);
    });
  }
  function makeFolder(raw: string) {
    const name = raw.trim();
    if (!name) return setNaming(null);
    if (selected.length > 0) return move(selected, name);
    start(async () => {
      const r = await createJournalAction({ date: today, title: "", body: "", folder: name });
      if (!r.ok) return toast(r.error, "error");
      setNaming(null);
      router.push(`/journal/${r.data}`);
    });
  }
  function openMenu(e: MouseEvent, entry: JournalEntry) {
    if (!canWrite) return;
    e.preventDefault();
    flushSync(() => setMenu({ entry, anchor: pointAt(e.clientX, e.clientY) }));
    const el = document.getElementById(MENU_ID);
    if (el?.matches(":popover-open")) el.hidePopover();
    // On a Mac the menu event fires on mouse-down; wait for release or that mouse-up dismisses the popover.
    if (e.buttons !== 0) window.addEventListener("pointerup", () => setTimeout(() => el?.showPopover()), { once: true, capture: true });
    else el?.showPopover();
  }
  function remove(entry: JournalEntry) {
    start(async () => {
      const r = await deleteJournalAction(entry.id);
      if (!r.ok) return toast(r.error, "error");
      toast("Entry deleted");
      if (pathname === `/journal/${entry.id}`) router.push("/journal");
    });
  }
  function toggle(id: string, shift: boolean) {
    if (shift && anchor) {
      const [a, b] = [order.indexOf(anchor), order.indexOf(id)].sort((x, y) => x - y);
      setSelected((s) => [...new Set([...s, ...order.slice(a, b + 1)])]);
    } else setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
    setAnchor(id);
  }
  function onRowClick(e: MouseEvent, id: string) {
    if (canWrite && (e.metaKey || e.ctrlKey || e.shiftKey)) {
      e.preventDefault();
      toggle(id, e.shiftKey);
    } else setSelected([]);
  }
  /** A drop target: dropping dragged entries moves them to `folder`. */
  const target = (key: string, folder: string) => ({
    onDragOver: (e: DragEvent) => {
      if (dragging.length === 0) return;
      e.preventDefault();
      setOver(key);
    },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setOver(null);
      const ids = dragging;
      setDragging([]);
      if (ids.length > 0) move(ids, folder);
    },
  });

  const list = (items: JournalEntry[]) => (
    <ul>
      {items.map((e) => {
        const active = pathname === `/journal/${e.id}`;
        const picked = selected.includes(e.id);
        return (
          <li
            key={e.id}
            className="group/row relative"
            onContextMenu={(ev) => openMenu(ev, e)}
            draggable={canWrite}
            onDragStart={(ev) => {
              const ids = picked ? selected : [e.id];
              ev.dataTransfer.setData("text/plain", ids.join(","));
              ev.dataTransfer.effectAllowed = "move";
              setDragging(ids);
            }}
            onDragEnd={() => {
              setDragging([]);
              setOver(null);
            }}
          >
            {canWrite && (
              <button
                type="button"
                role="checkbox"
                aria-checked={picked}
                aria-label={`Select ${e.title || "Untitled"}`}
                onClick={(ev) => toggle(e.id, ev.shiftKey)}
                className={cn(
                  "absolute top-2.5 left-3.5 z-[1] grid size-4 place-items-center rounded border",
                  picked ? "border-accent bg-accent text-accent-fg" : "border-line-strong bg-surface",
                  !picked && selected.length === 0 && "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100",
                )}
              >
                {picked && <Check className="size-3" strokeWidth={3.5} />}
              </button>
            )}
            <Link
              href={`/journal/${e.id}`}
              aria-current={active ? "page" : undefined}
              onClick={(ev) => onRowClick(ev, e.id)}
              draggable={false}
              className={cn(
                "mx-2 flex flex-col rounded-md px-2 py-1.5",
                (picked || active) && "bg-active",
                picked && "outline-1 -outline-offset-1 outline-accent",
                !picked && !active && "hover:bg-hover",
                dragging.includes(e.id) && "opacity-40",
              )}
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

  /** The line between folders: hover it to make a folder there. */
  const nameBox = (key: string, gap: boolean) =>
    naming === key ? (
      <FolderNameInput onDone={makeFolder} onCancel={() => setNaming(null)} moving={selected.length} pending={pending} />
    ) : (
      <button
        type="button"
        onClick={() => setNaming(key)}
        aria-label="New folder"
        className={cn(
          "mx-2 flex items-center gap-1.5 rounded-md px-2 text-xs text-fg-3 hover:bg-hover hover:text-fg",
          gap ? "h-2 w-[calc(100%-1rem)] overflow-hidden opacity-0 transition-[height,opacity] hover:h-6 hover:opacity-100 focus-visible:h-6 focus-visible:opacity-100" : "h-7",
        )}
      >
        <FolderPlus className="size-3.5 shrink-0" />
        New folder
      </button>
    );

  return (
    <nav
      aria-label="Journal entries"
      className={cn(
        "scroll-quiet w-full shrink-0 overflow-y-auto border-r border-line md:sticky md:top-12 md:block md:h-[calc(100dvh-3rem)] md:w-64",
        inEntry && "hidden",
      )}
    >
      {canWrite && selected.length > 0 && (
        <div className="sticky top-0 z-10 flex items-center gap-1.5 border-b border-line bg-canvas px-3 py-2">
          <span className="tabular shrink-0 text-xs font-medium">{selected.length} selected</span>
          <Select
            aria-label="Move selected to a folder"
            value=""
            disabled={pending}
            onChange={(e) => (e.target.value === NEW_FOLDER ? setNaming("top") : move(selected, e.target.value === "__none" ? "" : e.target.value))}
            className="h-7 min-w-0 flex-1 text-xs"
          >
            <option value="" disabled>
              Move to...
            </option>
            {sortedFolders.map(([name]) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
            <option value="__none">No folder</option>
            <option value={NEW_FOLDER}>New folder...</option>
          </Select>
          <button type="button" aria-label="Clear selection" onClick={() => setSelected([])} className="grid size-6 shrink-0 place-items-center rounded text-fg-3 hover:bg-hover hover:text-fg">
            <X className="size-3.5" />
          </button>
        </div>
      )}
      {canWrite && <div className="pt-2">{nameBox("top", false)}</div>}
      {sortedFolders.length > 0 && (
        <div className="py-1">
          {sortedFolders.map(([name, items]) => {
            const open = !closed.includes(name);
            return (
              <div key={name} className="group/folder">
                {canWrite && nameBox(name, true)}
                <div
                  {...target(name, name)}
                  className={cn("mx-2 flex items-center gap-1 rounded-md pr-1 hover:bg-hover", over === name && "bg-accent-soft outline-1 -outline-offset-1 outline-accent")}
                >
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
      {dragging.length > 0 && folders.size > 0 && (
        <div
          {...target("none", "")}
          className={cn("mx-2 my-1 rounded-md border border-dashed border-line-strong px-2 py-1.5 text-xs text-fg-3", over === "none" && "border-accent bg-accent-soft text-fg")}
        >
          Drop here to take out of a folder
        </div>
      )}
      {[...months].map(([month, items]) => (
        <div key={month} className="py-2">
          <p className="px-4 pb-1 text-2xs font-semibold tracking-wide text-fg-3 uppercase">{month}</p>
          {list(items)}
        </div>
      ))}
      <Popover
        id={MENU_ID}
        anchor={() => menu?.anchor ?? null}
        role="menu"
        aria-label={menu ? `Actions for ${menu.entry.title || "Untitled"}` : "Entry actions"}
        className="w-56 p-1"
      >
        {(close) =>
          menu && (
            <RowMenuItems
              key={menu.entry.id}
              entry={menu.entry}
              folders={sortedFolders.map(([name]) => name)}
              close={close}
              onMove={(folder) => move([menu.entry.id], folder)}
              onNewFolder={() => {
                setSelected([menu.entry.id]);
                setNaming("top");
              }}
              onDelete={() => remove(menu.entry)}
            />
          )
        }
      </Popover>
    </nav>
  );
}

function RowMenuItems({
  entry,
  folders,
  close,
  onMove,
  onNewFolder,
  onDelete,
}: {
  entry: JournalEntry;
  folders: string[];
  close: () => void;
  onMove: (folder: string) => void;
  onNewFolder: () => void;
  onDelete: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const item = "flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm outline-none hover:bg-hover focus-visible:bg-hover";
  const run = (fn: () => void) => () => {
    close();
    fn();
  };
  if (confirming)
    return (
      <div className="flex flex-col gap-2 p-2">
        <p className="text-sm">Delete this entry?</p>
        <div className="flex gap-1.5">
          <button type="button" role="menuitem" autoFocus onClick={run(onDelete)} className="h-7 rounded-md bg-danger px-2.5 text-xs font-medium text-white hover:opacity-90">
            Delete
          </button>
          <button type="button" role="menuitem" onClick={() => setConfirming(false)} className="h-7 rounded-md px-2.5 text-xs font-medium text-fg-2 hover:bg-hover">
            Keep
          </button>
        </div>
      </div>
    );
  return (
    <>
      <p className="px-2 pt-1 pb-0.5 text-2xs font-semibold tracking-wide text-fg-3 uppercase">Move to folder</p>
      {folders
        .filter((f) => f !== entry.folder)
        .map((f) => (
          <button key={f} type="button" role="menuitem" onClick={run(() => onMove(f))} className={item}>
            <Folder className="size-3.5 shrink-0 text-fg-3" />
            <span className="truncate">{f}</span>
          </button>
        ))}
      {entry.folder && (
        <button type="button" role="menuitem" onClick={run(() => onMove(""))} className={item}>
          <X className="size-3.5 shrink-0 text-fg-3" />
          No folder
        </button>
      )}
      <button type="button" role="menuitem" onClick={run(onNewFolder)} className={item}>
        <FolderPlus className="size-3.5 shrink-0 text-fg-3" />
        New folder...
      </button>
      <div className="my-1 h-px bg-line" />
      <button type="button" role="menuitem" onClick={() => setConfirming(true)} className={cn(item, "text-danger")}>
        <Trash2 className="size-3.5 shrink-0" />
        Delete entry
      </button>
    </>
  );
}

function FolderNameInput({ onDone, onCancel, moving, pending }: { onDone: (name: string) => void; onCancel: () => void; moving: number; pending: boolean }) {
  return (
    <form
      className="mx-2 flex items-center gap-1.5 px-2"
      onSubmit={(e) => {
        e.preventDefault();
        onDone(new FormData(e.currentTarget).get("name") as string);
      }}
    >
      <FolderPlus className="size-3.5 shrink-0 text-fg-3" />
      <input
        name="name"
        autoFocus
        maxLength={60}
        disabled={pending}
        aria-label="Folder name"
        placeholder={moving ? `Name it, move ${moving} in` : "Folder name"}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
        onBlur={(e) => !e.currentTarget.value.trim() && onCancel()}
        className="h-7 min-w-0 flex-1 rounded border border-line-strong bg-surface px-2 text-sm outline-none focus:border-accent"
      />
    </form>
  );
}
