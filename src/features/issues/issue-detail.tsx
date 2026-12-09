"use client";

import { Camera, Check, FileText, Link2, Paperclip, Plus, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { addIssueMediaAction, convertIssueAction, deleteIssueAction, removeIssueMediaAction, setIssueCategoryAction, setIssueFixedAction, setIssueNoteAction } from "@/app/(app)/issues/actions";
import { useCan, useWorkspace } from "@/components/shell/workspace";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Dialog } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/field";
import { SubteamDot } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { accessToken, drivePickerEnabled, driveUploadEnabled, hasDriveToken, pickDriveFiles, preloadDriveSignIn, uploadToDrive } from "@/features/tasks/drive-picker";
import { useTaskDialog } from "@/features/tasks/task-dialog";
import type { Issue, IssueMedia } from "@/lib/issues";
import { CategoryChips, type Robot, type Run } from "./issue-bits";

const isImage = (url: string) => /\.(png|jpe?g|gif|webp)(\?|#|$)/i.test(url);

/** An issue opened like a task card, without being a task: tags, status, details, photos and videos, the fix. */
export function IssueDetail({ issue, robots, run, onClose }: { issue: Issue; robots: Robot[]; run: Run; onClose: () => void }) {
  const ws = useWorkspace();
  const { openTask } = useTaskDialog();
  const canDelete = useCan("task:write") || issue.createdBy === ws.me.uid;
  const [fix, setFix] = useState(issue.fix);
  const [details, setDetails] = useState(issue.description);
  const [converting, setConverting] = useState(false);
  const robot = robots.find((r) => r.id === issue.robotId)?.name;
  const author = ws.lookup.user(issue.createdBy)?.displayName;
  const meta = [robot, issue.competition ? (issue.match ? `Match ${issue.match}` : "Competition") : "", author, new Date(issue.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })].filter(Boolean).join(" · ");

  return (
    <Dialog
      open
      onClose={onClose}
      title="Issue"
      size="lg"
      footer={
        <>
          {canDelete && (
            <Button
              variant="ghost"
              className="mr-auto text-danger"
              onClick={() => {
                run(() => deleteIssueAction(issue.id));
                onClose();
              }}
            >
              <Trash2 />
              Delete
            </Button>
          )}
          {issue.taskId ? (
            <Button
              variant="ghost"
              onClick={() => {
                onClose();
                openTask(issue.taskId!);
              }}
            >
              Open task
            </Button>
          ) : (
            !issue.fixed && (
              <Button variant="ghost" onClick={() => setConverting((v) => !v)}>
                Make task
              </Button>
            )
          )}
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5 p-1">
        <div className="flex items-start gap-3">
          <button
            type="button"
            role="checkbox"
            aria-checked={issue.fixed}
            aria-label={issue.fixed ? "Mark as open" : "Mark as fixed"}
            onClick={() => run(() => setIssueFixedAction(issue.id, !issue.fixed, fix))}
            className={cn("mt-1 grid size-4 shrink-0 place-items-center rounded-full border", issue.fixed ? "border-accent bg-accent text-accent-fg" : "border-line-strong hover:border-accent")}
          >
            {issue.fixed && <Check className="size-3" />}
          </button>
          <div className="min-w-0">
            <h2 className={cn("text-base font-semibold break-words", issue.fixed && "text-fg-3 line-through")}>{issue.text}</h2>
            <p className="text-xs text-fg-3">{meta}</p>
          </div>
        </div>

        {converting && (
          <div className="flex flex-wrap gap-1.5">
            {ws.subteams.map((s) => (
              <Button
                key={s.id}
                size="sm"
                variant="ghost"
                onClick={() => {
                  setConverting(false);
                  run(() => convertIssueAction(issue.id, s.id));
                }}
              >
                <SubteamDot color={s.color} />
                {s.name}
              </Button>
            ))}
          </div>
        )}

        <Section title="Type">
          <CategoryChips label="Type of problem" value={issue.categories} onChange={(next) => run(() => setIssueCategoryAction(issue.id, next))} />
        </Section>

        <Section title="Details">
          <Textarea
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            onBlur={() => details.trim() !== issue.description && run(() => setIssueNoteAction(issue.id, details))}
            placeholder="What happened, what you tried"
            maxLength={2000}
            rows={3}
            aria-label="Details"
          />
        </Section>

        <Section title="What fixed it">
          <Input
            value={fix}
            onChange={(e) => setFix(e.target.value)}
            onBlur={() => issue.fixed && fix.trim() !== issue.fix && run(() => setIssueFixedAction(issue.id, true, fix))}
            placeholder={issue.fixed ? "Fix note (optional)" : "Written when it's marked fixed (optional)"}
            maxLength={1000}
            aria-label="What fixed it"
          />
        </Section>

        <Section title="Photos and videos">
          <Media issue={issue} run={run} />
        </Section>
      </div>
    </Dialog>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-xs font-semibold tracking-wide text-fg-3 uppercase">{title}</h3>
      {children}
    </section>
  );
}

function Media({ issue, run }: { issue: Issue; run: Run }) {
  const ws = useWorkspace();
  const toast = useToast();
  const [link, setLink] = useState<string | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  useEffect(() => {
    if (driveUploadEnabled) preloadDriveSignIn().catch(() => {});
  }, []);

  const addLink = () => {
    const url = (link ?? "").trim();
    setLink(null);
    if (url) run(() => addIssueMediaAction(issue.id, { url }));
  };
  // The Google sign-in popup has to open straight from a tap, so the first tap signs in and the next one picks the file.
  function choose(input: HTMLInputElement | null) {
    if (hasDriveToken()) return input?.click();
    accessToken(ws.me.email).then(
      () => toast("Signed in to Google. Tap again to choose."),
      (e) => e instanceof Error && e.message && toast(e.message, "error"),
    );
  }
  async function upload(list: FileList | null) {
    if (!list?.length) return;
    setUploading(true);
    try {
      for (const f of list) {
        const up = await uploadToDrive(f, ws.me.email);
        await addIssueMediaAction(issue.id, { url: up.url, title: up.name });
      }
    } catch (e) {
      if (e instanceof Error && e.message) toast(e.message, "error");
    } finally {
      setUploading(false);
    }
  }
  async function pickDrive() {
    try {
      for (const f of await pickDriveFiles(ws.me.email)) await addIssueMediaAction(issue.id, { url: f.url, title: f.name });
    } catch (e) {
      if (e instanceof Error && e.message) toast(e.message, "error");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {issue.media.map((m) => (
        <MediaItem key={m.url} media={m} onRemove={() => run(() => removeIssueMediaAction(issue.id, m))} />
      ))}
      {link === null ? (
        <span className="flex gap-1">
          {driveUploadEnabled && (
            <>
              {/* capture opens the phone camera, with photo and video; the other input opens Photos or the computer's files. */}
              <input ref={camera} type="file" accept="image/*,video/*" capture="environment" hidden onChange={(e) => void upload(e.target.files).then(() => (e.target.value = ""))} />
              <input ref={files} type="file" multiple hidden onChange={(e) => void upload(e.target.files).then(() => (e.target.value = ""))} />
              <Button size="sm" variant="ghost" disabled={uploading} onClick={() => choose(camera.current)}>
                <Camera />
                {uploading ? "Uploading…" : "Take"}
              </Button>
              <Button size="sm" variant="ghost" disabled={uploading} onClick={() => choose(files.current)}>
                <Paperclip />
                Upload
              </Button>
            </>
          )}
          {drivePickerEnabled && (
            <Button size="sm" variant="ghost" onClick={pickDrive}>
              <FileText />
              Drive
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setLink("")}>
            <Plus />
            {driveUploadEnabled || drivePickerEnabled ? "Link" : "Photo / video link"}
          </Button>
        </span>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addLink();
          }}
          onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setLink(null)}
          className="flex w-full max-w-md gap-2"
        >
          <Input autoFocus value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setLink(null))} placeholder="Paste a link to a photo or video" aria-label="Media link" />
          <Button type="submit">Add</Button>
        </form>
      )}
    </div>
  );
}

function MediaItem({ media, onRemove }: { media: IssueMedia; onRemove: () => void }) {
  const label = media.title || new URL(media.url).hostname;
  return (
    <span className="group/media relative">
      <a href={media.url} target="_blank" rel="noreferrer" title={label}>
        {isImage(media.url) ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={media.url} alt={label} className="h-16 rounded-md border border-line object-cover" />
        ) : (
          <span className="inline-flex h-7 max-w-48 items-center gap-1.5 rounded-md border border-line px-2 text-xs text-fg-2 hover:bg-hover">
            <Link2 className="size-3.5 shrink-0" />
            <span className="truncate">{label}</span>
          </span>
        )}
      </a>
      <button
        type="button"
        aria-label={`Remove ${label}`}
        onClick={onRemove}
        className="absolute -top-1.5 -right-1.5 grid size-4 place-items-center rounded-full bg-surface text-fg-3 shadow hover:text-danger"
      >
        <X className="size-3" />
      </button>
    </span>
  );
}
