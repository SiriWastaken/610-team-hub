"use client";

import { ArrowLeft, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { deleteJournalAction, updateJournalAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { formatDate, formatTimestamp } from "@/lib/dates";
import type { JournalEntry } from "@/lib/domain";

type SaveState = "saved" | "dirty" | "saving" | "error";
const AUTOSAVE_MS = 800;

export function JournalEditor({ entry, author, canEdit }: { entry: JournalEntry; author: string; canEdit: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [doc, setDoc] = useState({ date: entry.date, title: entry.title, body: entry.body });
  const [state, setState] = useState<SaveState>("saved");
  const [savedAt, setSavedAt] = useState(entry.updatedAt);
  const [confirm, setConfirm] = useState(false);
  const [deleting, startDelete] = useTransition();
  const lastSaved = useRef(doc);
  const latest = useRef(doc);
  const inFlight = useRef<Promise<void> | null>(null);
  const body = useRef<HTMLTextAreaElement>(null);

  const save = useCallback(async () => {
    if (inFlight.current) await inFlight.current;
    const snapshot = latest.current;
    if (JSON.stringify(snapshot) === JSON.stringify(lastSaved.current)) return setState("saved");
    setState("saving");
    inFlight.current = (async () => {
      const r = await updateJournalAction(entry.id, snapshot);
      if (!r.ok) {
        setState("error");
        if (r.fieldErrors?.date) toast(r.error, "error");
        return;
      }
      const listChanged = snapshot.title !== lastSaved.current.title || snapshot.date !== lastSaved.current.date;
      lastSaved.current = snapshot;
      setSavedAt(r.data);
      setState(JSON.stringify(latest.current) === JSON.stringify(snapshot) ? "saved" : "dirty");
      if (listChanged) router.refresh();
    })();
    await inFlight.current;
    inFlight.current = null;
  }, [entry.id, router, toast]);

  // Debounced autosave after each change.
  useEffect(() => {
    latest.current = doc;
    if (JSON.stringify(doc) === JSON.stringify(lastSaved.current)) return;
    setState("dirty");
    const t = setTimeout(save, AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [doc, save]);

  // Retry failed saves, save on Cmd/Ctrl+S, and warn before leaving with unsaved text.
  useEffect(() => {
    if (state !== "error") return;
    const t = setTimeout(save, 4000);
    return () => clearTimeout(t);
  }, [state, save]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        void save();
      }
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (JSON.stringify(latest.current) !== JSON.stringify(lastSaved.current)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", onLeave);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", onLeave);
    };
  }, [save]);

  // Grow the body field with its content so the page scrolls, not the textarea.
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [doc.body]);

  const status = { saved: `Saved ${formatTimestamp(savedAt)}`, dirty: "Editing", saving: "Saving…", error: "Not saved. Retrying" }[state];

  return (
    <article className="mx-auto w-full max-w-[720px] px-5 pt-6 pb-24 md:px-10 md:pt-10">
      <div className="mb-6 flex items-center gap-3 text-xs text-fg-3">
        <Link href="/journal" className="-ml-1 grid size-6 place-items-center rounded hover:bg-hover md:hidden" aria-label="All entries">
          <ArrowLeft className="size-4" />
        </Link>
        {canEdit ? (
          <input
            type="date"
            aria-label="Entry date"
            value={doc.date}
            onChange={(e) => e.target.value && setDoc((d) => ({ ...d, date: e.target.value }))}
            className="rounded bg-transparent text-xs text-fg-2 outline-none hover:bg-hover"
          />
        ) : (
          <span>{formatDate(entry.date, "long")}</span>
        )}
        <span>by {author}</span>
        {canEdit && (
          <span className="ml-auto flex items-center gap-2">
            <span role="status" className={state === "error" ? "text-danger" : undefined} data-testid="save-state">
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
            aria-label="Title"
            placeholder="Untitled"
            value={doc.title}
            onChange={(e) => setDoc((d) => ({ ...d, title: e.target.value }))}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), body.current?.focus())}
            className="w-full bg-transparent text-[26px] leading-tight font-semibold tracking-tight outline-none placeholder:text-fg-3 focus-visible:outline-none"
          />
          <textarea
            ref={body}
            aria-label="Entry"
            placeholder="Write about today's build session, decisions, and what comes next."
            value={doc.body}
            onChange={(e) => setDoc((d) => ({ ...d, body: e.target.value }))}
            className="mt-4 min-h-[50vh] w-full resize-none overflow-hidden bg-transparent text-[15px] leading-7 outline-none placeholder:text-fg-3 focus-visible:outline-none"
          />
        </>
      ) : (
        <>
          <h2 className="text-[26px] leading-tight font-semibold tracking-tight">{entry.title || "Untitled"}</h2>
          <div className="mt-4 text-[15px] leading-7 whitespace-pre-wrap">{entry.body || <span className="text-fg-3">This entry is empty.</span>}</div>
        </>
      )}
    </article>
  );
}
