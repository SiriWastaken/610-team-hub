"use client";

import { ArrowLeft, Trash2 } from "lucide-react";
import Link from "next/link";
import { DatePicker } from "@/components/ui/date-picker";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import * as Y from "yjs";
import { deleteJournalAction, markMentionsReadAction, updateJournalAction, updateJournalBodyAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { formatDate, formatTimestamp } from "@/lib/dates";
import { ROLES, VISIBILITY_LABELS, type JournalEntry, type Role } from "@/lib/domain";
import { canSee } from "@/lib/permissions";
import { useWorkspace } from "@/components/shell/workspace";
import { mergeField } from "@/lib/merge";
import { JournalBody } from "./journal-body";
import { connectLiveDoc, type LiveStatus } from "./live-doc";
import { normalizeMarkdown } from "./schema";

type SaveState = "saved" | "dirty" | "saving" | "error";
type Doc = Pick<JournalEntry, "date" | "title" | "folder" | "visibleTo">;
const AUTOSAVE_MS = 400;

const BODY_SAVE_MS = 3000;

const docOf = ({ date, title, folder, visibleTo }: Doc): Doc => ({ date, title, folder, visibleTo });
const FIELDS = ["date", "title", "folder", "visibleTo"] as const;
const sameDoc = (a: Doc, b: Doc) => FIELDS.every((k) => a[k] === b[k]);
const merge = (base: Doc, mine: Doc, theirs: Doc): Doc => ({
  date: mergeField(base.date, mine.date, theirs.date),
  title: mergeField(base.title, mine.title, theirs.title),
  folder: mergeField(base.folder, mine.folder, theirs.folder),
  visibleTo: mergeField(base.visibleTo, mine.visibleTo, theirs.visibleTo),
});

/**
 * A full-page entry like a Google Doc. The text is a shared document that everyone sees change live (see
 * live-doc.ts). The title, date, folder and who can see it autosave and merge: each save sends the version it
 * started from, and the server merges in anyone else's edits. The server also keeps a Markdown copy of the text.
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
  const [confirm, setConfirm] = useState(false);
  const [deleting, startDelete] = useTransition();
  const lastSaved = useRef<Doc>(docOf(entry));
  const latest = useRef<Doc>(doc);
  const savedAtRef = useRef(entry.updatedAt);
  const inFlight = useRef<Promise<void> | null>(null);
  const title = useRef<HTMLInputElement>(null);
  const [folder, setFolder] = useState(entry.folder);

  /** Take a merged version (someone else's edits) as what is on screen. */
  const adopt = useCallback((next: Doc) => {
    if (sameDoc(latest.current, next)) return;
    latest.current = next;
    setDoc(next);
    setFolder(next.folder);
  }, []);

  // The text: a shared document, kept in step with everyone else editing it.
  const [ydoc] = useState(() => new Y.Doc());
  const [live, setLive] = useState<LiveStatus>("connecting");
  // An empty entry has nothing to wait for, so writing can start at once; others show once their text has loaded.
  const [reason, setWhy] = useState("");
  const [ready, setReady] = useState(!entry.body.trim());
  const [focusText, setFocusText] = useState(false);
  const link = useRef<ReturnType<typeof connectLiveDoc> | null>(null);
  useEffect(() => {
    const l = connectLiveDoc(entry.id, ydoc, (s, reason) => {
      setLive(s);
      if (reason) setWhy(reason);
      if (s === "live" || s === "saving") setReady(true);
    });
    link.current = l;
    return () => l.close();
  }, [entry.id, ydoc]);

  // The server keeps a Markdown copy of the text for the entry list and @mention notices, saved after a pause.
  // Everyone sends it after any change; the server ignores copies that match what it has.
  const markdown = useRef<string | null>(null);
  const sentMarkdown = useRef(normalizeMarkdown(entry.body));
  const bodyTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const sendMarkdown = useCallback(() => {
    clearTimeout(bodyTimer.current);
    const md = markdown.current === null ? null : normalizeMarkdown(markdown.current);
    if (md === null || md === sentMarkdown.current) return;
    sentMarkdown.current = md;
    void updateJournalBodyAction(entry.id, md).then((r) => {
      if (!r.ok) sentMarkdown.current = ""; // tries again after the next edit
    });
  }, [entry.id]);
  const onMarkdown = useCallback(
    (md: string) => {
      markdown.current = md;
      clearTimeout(bodyTimer.current);
      bodyTimer.current = setTimeout(sendMarkdown, BODY_SAVE_MS);
    },
    [sendMarkdown],
  );
  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && sendMarkdown();
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      sendMarkdown();
    };
  }, [sendMarkdown]);

  // Opening an entry clears the reader's mentions in it.
  const mentioned = ws.mentions.some((m) => m.kind === "journal" && m.targetId === entry.id);
  useEffect(() => {
    if (mentioned) void markMentionsReadAction(entry.id);
  }, [mentioned, entry.id]);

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
  const receive = useCallback(
    (entry: JournalEntry) => {
      if (entry.updatedAt <= savedAtRef.current) return;
      const theirs = docOf(entry);
      const base = lastSaved.current;
      lastSaved.current = theirs;
      markSaved(entry.updatedAt);
      adopt(merge(base, latest.current, theirs));
    },
    [adopt],
  );
  useEffect(() => receive(entry), [entry, receive]);

  // The live stream says an entry changed: fetch just this one (a page refresh is much slower) and merge it.
  useEffect(() => {
    const onChanged = async () => {
      const res = await fetch(`/api/journal/${entry.id}`, { cache: "no-store" }).catch(() => null);
      if (res?.ok) receive((await res.json()) as JournalEntry);
    };
    window.addEventListener("journal-changed", onChanged);
    return () => window.removeEventListener("journal-changed", onChanged);
  }, [entry.id, receive]);

  // Debounced autosave after each change.
  useEffect(() => {
    latest.current = doc;
    if (sameDoc(doc, lastSaved.current)) return setState((s) => (s === "saving" ? s : "saved"));
    setState("dirty");
    const t = setTimeout(save, AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [doc, save]);

  // Retry failed saves, save on Cmd/Ctrl+S, and warn before leaving unsaved.
  useEffect(() => {
    if (state !== "error") return;
    const t = setTimeout(save, 4000);
    return () => clearTimeout(t);
  }, [state, save]);
  useEffect(() => {
    if (!canEdit) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key === "s") {
        e.preventDefault();
        void save();
      }
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (!sameDoc(latest.current, lastSaved.current) || link.current?.hasUnsent()) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", onLeave);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", onLeave);
    };
  }, [save, canEdit]);

  const shown: SaveState = live === "offline" ? "error" : live === "saving" && state === "saved" ? "saving" : state;
  const status = { saved: `Saved ${formatTimestamp(savedAt)}`, dirty: "Editing", saving: "Saving…", error: "Not saved. Retrying" }[shown];

  return (
    <article
      className="mx-auto flex min-h-full w-full max-w-[760px] flex-col px-5 pt-6 pb-24 md:px-10 md:pt-10"
      // Clicking empty space around the text puts the caret at the end, like a document.
      onMouseDown={(e) => {
        if (!canEdit || e.target !== e.currentTarget) return;
        e.preventDefault();
        (e.currentTarget.querySelector('[aria-label="Entry"]') as HTMLElement | null)?.focus();
      }}
    >
      <div className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-fg-3">
        <Link href="/journal" className="-ml-1 grid size-6 place-items-center rounded hover:bg-hover md:hidden" aria-label="All entries">
          <ArrowLeft className="size-4" />
        </Link>
        {canEdit ? (
          <DatePicker
            label="Entry date"
            variant="quiet"
            clearable={false}
            className="w-auto"
            value={doc.date}
            onChange={(v) => v && setDoc((d) => ({ ...d, date: v }))}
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
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
              // Saved when done typing, so the list never shows half a folder name.
              onBlur={() => setDoc((d) => ({ ...d, folder: folder.trim() }))}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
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
              className="field-sizing-content rounded bg-transparent text-xs text-fg-2 outline-none hover:bg-hover focus-visible:bg-hover"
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
            <span role="status" className={shown === "error" ? "text-danger" : undefined} data-testid="save-state">
              {status}
            </span>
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
                      markdown.current = null;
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
        <input
          ref={title}
          aria-label="Title"
          placeholder="Untitled"
          autoFocus={!entry.title}
          value={doc.title}
          onChange={(e) => setDoc((d) => ({ ...d, title: e.target.value }))}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            setFocusText(!ready); // still loading: the text takes focus once it appears
            (e.currentTarget.closest("article")?.querySelector('[aria-label="Entry"]') as HTMLElement | null)?.focus();
          }}
          className="w-full bg-transparent text-[28px] leading-tight font-semibold tracking-tight outline-none placeholder:text-fg-3 focus-visible:outline-none"
        />
      ) : (
        <h2 className="text-[28px] leading-tight font-semibold tracking-tight">{entry.title || "Untitled"}</h2>
      )}
      {ready ? (
        <JournalBody doc={ydoc} onMarkdown={onMarkdown} editable={canEdit} visibleTo={doc.visibleTo} autoFocus={canEdit && (Boolean(entry.title) || focusText)} />
      ) : live === "offline" ? (
        <p className="mt-4 text-sm text-fg-2">
          Live editing could not connect.{" "}
          <button type="button" className="underline" onClick={() => window.location.reload()}>
            Reload
          </button>{" "}
          to try again.
          {reason && <span className="block text-xs text-fg-3">Reason: {reason}</span>}
        </p>
      ) : (
        <p className="mt-4 text-sm text-fg-3">Opening…</p>
      )}
    </article>
  );
}
