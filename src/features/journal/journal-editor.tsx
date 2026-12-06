"use client";

import { ArrowLeft, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { deleteJournalAction, updateJournalAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { useToast } from "@/components/ui/toast";
import { formatDate, formatTimestamp } from "@/lib/dates";
import { ROLES, VISIBILITY_LABELS, type JournalEntry, type Role } from "@/lib/domain";
import { canSee } from "@/lib/permissions";
import { useWorkspace } from "@/components/shell/workspace";
import { continueList, toggleWrap, type Edit } from "@/lib/markdown-edit";
import { mergeField, mergeText, shiftCaret } from "@/lib/merge";
import { Markdown } from "./markdown";

type SaveState = "saved" | "dirty" | "saving" | "error";
type Doc = Pick<JournalEntry, "date" | "title" | "body" | "folder" | "visibleTo">;
const AUTOSAVE_MS = 800;

const docOf = ({ date, title, body, folder, visibleTo }: Doc): Doc => ({ date, title, body, folder, visibleTo });
const FIELDS = ["date", "title", "folder", "visibleTo"] as const;
const sameDoc = (a: Doc, b: Doc) => a.body === b.body && FIELDS.every((k) => a[k] === b[k]);
const merge = (base: Doc, mine: Doc, theirs: Doc): Doc => ({
  date: mergeField(base.date, mine.date, theirs.date),
  title: mergeField(base.title, mine.title, theirs.title),
  folder: mergeField(base.folder, mine.folder, theirs.folder),
  visibleTo: mergeField(base.visibleTo, mine.visibleTo, theirs.visibleTo),
  body: mergeText(base.body, mine.body, theirs.body),
});

/**
 * Writes autosave and merge: each save sends the version it started from, and the server merges in anyone
 * else's edits. Other people's saves also arrive live and merge into the open editor, keeping the caret.
 */
export function JournalEditor({
  entry,
  author,
  editedBy,
  canEdit,
  folders,
}: {
  entry: JournalEntry;
  author: string;
  editedBy: string | null;
  canEdit: boolean;
  /** Existing folder names, offered while typing one. */
  folders: string[];
}) {
  const ws = useWorkspace();
  const router = useRouter();
  const toast = useToast();
  const [doc, setDoc] = useState<Doc>(() => docOf(entry));
  const [state, setState] = useState<SaveState>("saved");
  const [savedAt, setSavedAt] = useState(entry.updatedAt);
  const [preview, setPreview] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [deleting, startDelete] = useTransition();
  const lastSaved = useRef<Doc>(docOf(entry));
  const latest = useRef<Doc>(doc);
  const savedAtRef = useRef(entry.updatedAt);
  const inFlight = useRef<Promise<void> | null>(null);
  const body = useRef<HTMLTextAreaElement>(null);
  const title = useRef<HTMLInputElement>(null);
  const caret = useRef<[number, number] | null>(null);

  /** Replace the text from outside the textarea (a merge), keeping the caret where the person was typing. */
  const adopt = useCallback((next: Doc) => {
    const prev = latest.current;
    if (sameDoc(prev, next)) return;
    const el = body.current;
    if (el && document.activeElement === el && prev.body !== next.body)
      caret.current = [shiftCaret(prev.body, next.body, el.selectionStart), shiftCaret(prev.body, next.body, el.selectionEnd)];
    latest.current = next;
    setDoc(next);
  }, []);

  const markSaved = (at: number) => {
    savedAtRef.current = at;
    setSavedAt(at);
  };

  const save = useCallback(async () => {
    if (inFlight.current) await inFlight.current;
    const snapshot = latest.current;
    if (sameDoc(snapshot, lastSaved.current)) return setState("saved");
    setState("saving");
    inFlight.current = (async () => {
      const r = await updateJournalAction(entry.id, { ...snapshot, base: lastSaved.current });
      if (!r.ok) {
        setState("error");
        if (r.fieldErrors?.date) toast(r.error, "error");
        return;
      }
      const stored = docOf(r.data);
      const listChanged = FIELDS.some((k) => stored[k] !== lastSaved.current[k]);
      lastSaved.current = stored;
      markSaved(r.data.updatedAt);
      // Someone else's edits may have been merged in, and the person may have kept typing meanwhile.
      adopt(sameDoc(latest.current, snapshot) ? stored : merge(snapshot, latest.current, stored));
      setState(sameDoc(latest.current, stored) ? "saved" : "dirty");
      if (listChanged) router.refresh();
    })();
    await inFlight.current;
    inFlight.current = null;
  }, [entry.id, router, toast, adopt]);

  // Someone else saved: merge their version into what is on screen.
  useEffect(() => {
    if (entry.updatedAt <= savedAtRef.current) return;
    const theirs = docOf(entry);
    const base = lastSaved.current;
    lastSaved.current = theirs;
    markSaved(entry.updatedAt);
    adopt(merge(base, latest.current, theirs));
  }, [entry, adopt]);

  useLayoutEffect(() => {
    const el = body.current;
    if (el && caret.current) el.setSelectionRange(...caret.current);
    caret.current = null;
  }, [doc.body]);

  // Debounced autosave after each change.
  useEffect(() => {
    latest.current = doc;
    if (sameDoc(doc, lastSaved.current)) return setState((s) => (s === "saving" ? s : "saved"));
    setState("dirty");
    const t = setTimeout(save, AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [doc, save]);

  // Retry failed saves, save on Cmd/Ctrl+S, toggle preview on Cmd/Ctrl+E, and warn before leaving unsaved.
  useEffect(() => {
    if (state !== "error") return;
    const t = setTimeout(save, 4000);
    return () => clearTimeout(t);
  }, [state, save]);
  useEffect(() => {
    if (!canEdit) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      if (e.key === "s") {
        e.preventDefault();
        void save();
      } else if (e.key === "e") {
        e.preventDefault();
        setPreview((p) => !p);
      }
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (!sameDoc(latest.current, lastSaved.current)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", onLeave);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", onLeave);
    };
  }, [save, canEdit]);

  // Ready to type on arrival: an untitled entry starts at the title, anything else at the end of the text.
  useEffect(() => {
    if (!canEdit) return;
    if (!lastSaved.current.title) return title.current?.focus();
    const el = body.current;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  }, [canEdit]);

  // Grow the body field with its content so the page scrolls, not the textarea.
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [doc.body, preview]);

  const apply = (e: Edit) => {
    caret.current = [e.start, e.end];
    setDoc((d) => ({ ...d, body: e.value }));
  };
  const onBodyKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const { value, selectionStart: s, selectionEnd: end } = e.currentTarget;
    const mod = e.metaKey || e.ctrlKey;
    let edit: Edit | null = null;
    if (e.key === "Enter" && !mod && !e.shiftKey && !e.nativeEvent.isComposing) edit = continueList(value, s, end);
    else if (mod && !e.shiftKey && (e.key === "b" || e.key === "i")) edit = toggleWrap(value, s, end, e.key === "b" ? "**" : "*");
    if (!edit) return;
    e.preventDefault();
    apply(edit);
  };

  const status = { saved: `Saved ${formatTimestamp(savedAt)}`, dirty: "Editing", saving: "Saving…", error: "Not saved. Retrying" }[state];

  return (
    <article
      className="mx-auto flex min-h-full w-full max-w-[760px] flex-col px-5 pt-6 pb-24 md:px-10 md:pt-10"
      // Clicking empty space around the text puts the caret at the end, like a notes app.
      onMouseDown={(e) => {
        if (!canEdit || preview || e.target !== e.currentTarget) return;
        e.preventDefault();
        const el = body.current;
        el?.focus();
        el?.setSelectionRange(el.value.length, el.value.length);
      }}
    >
      <div className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-fg-3">
        <Link href="/journal" className="-ml-1 grid size-6 place-items-center rounded hover:bg-hover md:hidden" aria-label="All entries">
          <ArrowLeft className="size-4" />
        </Link>
        {canEdit ? (
          <input
            type="date"
            aria-label="Entry date"
            value={doc.date}
            onChange={(e) => e.target.value && setDoc((d) => ({ ...d, date: e.target.value }))}
            className="rounded bg-transparent text-xs text-fg-2 outline-none hover:bg-hover focus-visible:bg-hover"
          />
        ) : (
          <span>{formatDate(entry.date, "long")}</span>
        )}
        {canEdit ? (
          <>
            <input
              aria-label="Folder"
              placeholder="No folder"
              list="journal-folders"
              value={doc.folder}
              onChange={(e) => setDoc((d) => ({ ...d, folder: e.target.value }))}
              className="w-28 rounded bg-transparent px-1 text-xs text-fg-2 outline-none placeholder:text-fg-3 hover:bg-hover focus-visible:bg-hover"
            />
            <datalist id="journal-folders">
              {folders.map((f) => (
                <option key={f} value={f} />
              ))}
            </datalist>
            <select
              aria-label="Who can see this"
              value={doc.visibleTo}
              onChange={(e) => setDoc((d) => ({ ...d, visibleTo: e.target.value as Role }))}
              className="rounded bg-transparent text-xs text-fg-2 outline-none hover:bg-hover focus-visible:bg-hover"
            >
              {ROLES.filter((r) => canSee(ws.me.role, r, ws.me.admin)).map((r) => (
                <option key={r} value={r}>
                  {VISIBILITY_LABELS[r]}
                </option>
              ))}
            </select>
          </>
        ) : (
          <>
            {entry.folder && <span>{entry.folder}</span>}
            {entry.visibleTo !== "member" && <span>{VISIBILITY_LABELS[entry.visibleTo]}</span>}
          </>
        )}
        <span>
          by {author}
          {editedBy && `, last edited by ${editedBy}`}
        </span>
        {canEdit && (
          <span className="ml-auto flex items-center gap-2">
            <span role="status" className={state === "error" ? "text-danger" : undefined} data-testid="save-state">
              {status}
            </span>
            <div role="group" aria-label="Mode" className="flex rounded-md border border-line p-0.5">
              {(["Write", "Preview"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={(m === "Preview") === preview}
                  title={`${m} (Ctrl or Cmd+E)`}
                  onClick={() => setPreview(m === "Preview")}
                  className={cn("rounded px-2 py-0.5", (m === "Preview") === preview ? "bg-active text-fg" : "hover:text-fg")}
                >
                  {m}
                </button>
              ))}
            </div>
            {confirm ? (
              <>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={deleting}
                  onClick={() =>
                    startDelete(async () => {
                      const r = await deleteJournalAction(entry.id);
                      if (!r.ok) return toast(r.error, "error");
                      lastSaved.current = latest.current;
                      router.push("/journal");
                    })
                  }
                >
                  Delete entry
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
                  Keep
                </Button>
              </>
            ) : (
              <Button size="icon" variant="ghost" aria-label="Delete entry" onClick={() => setConfirm(true)}>
                <Trash2 />
              </Button>
            )}
          </span>
        )}
      </div>

      {canEdit ? (
        <>
          <input
            ref={title}
            aria-label="Title"
            placeholder="Untitled"
            value={doc.title}
            onChange={(e) => setDoc((d) => ({ ...d, title: e.target.value }))}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), setPreview(false), body.current?.focus())}
            className="w-full bg-transparent text-[28px] leading-tight font-semibold tracking-tight outline-none placeholder:text-fg-3 focus-visible:outline-none"
          />
          {preview && (
            <div className="mt-4 min-h-[calc(100dvh-16rem)] cursor-text" onClick={(e) => !(e.target as HTMLElement).closest("a, input") && setPreview(false)}>
              {doc.body.trim() ? <Markdown>{doc.body}</Markdown> : <p className="text-[15px] text-fg-3">Nothing written yet.</p>}
            </div>
          )}
          <textarea
            ref={body}
            aria-label="Entry"
            hidden={preview}
            placeholder="Write about today's build session, decisions, and what comes next. Markdown works: # headings, **bold**, - lists, - [ ] checklists."
            value={doc.body}
            onChange={(e) => setDoc((d) => ({ ...d, body: e.target.value }))}
            onKeyDown={onBodyKey}
            spellCheck
            className="mt-4 min-h-[calc(100dvh-16rem)] w-full flex-1 resize-none overflow-hidden bg-transparent text-[15px] leading-7 outline-none placeholder:text-fg-3 focus-visible:outline-none"
          />
        </>
      ) : (
        <>
          <h2 className="text-[28px] leading-tight font-semibold tracking-tight">{entry.title || "Untitled"}</h2>
          <div className="mt-4">{entry.body.trim() ? <Markdown>{entry.body}</Markdown> : <p className="text-fg-3">This entry is empty.</p>}</div>
        </>
      )}
    </article>
  );
}
