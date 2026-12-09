"use client";

import { ArrowRight, Camera, Check, FileText, Link2, Paperclip, Plus, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { addIssueMediaAction, convertIssueAction, deleteIssueAction, logIssueAction, removeIssueMediaAction, setIssueCategoryAction, setIssueFixedAction, setIssueNoteAction } from "@/app/(app)/issues/actions";
import { useCan, useWorkspace } from "@/components/shell/workspace";
import { Button, buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Input, Select, Textarea } from "@/components/ui/field";
import { SubteamDot } from "@/components/ui/icons";
import { EmptyState } from "@/components/ui/misc";
import { Popover } from "@/components/ui/popover";
import { useToast } from "@/components/ui/toast";
import { useTaskDialog } from "@/features/tasks/task-dialog";
import { driveUploadEnabled, drivePickerEnabled, hasDriveToken, accessToken, pickDriveFiles, preloadDriveSignIn, uploadToDrive } from "@/features/tasks/drive-picker";
import { ISSUE_CATEGORIES, ISSUE_CATEGORY_LABELS, type Issue, type IssueCategory, type IssueMedia } from "@/lib/issues";

type Robot = { id: string; name: string; archived: boolean };

/** Type, press Enter: the issue is logged and the box is ready for the next one. */
export function IssuesView({ issues, robots }: { issues: Issue[]; robots: Robot[] }) {
  const toast = useToast();
  const [, start] = useTransition();
  const [text, setText] = useState("");
  const [category, setCategory] = useState<IssueCategory | null>(null);
  const [filter, setFilter] = useState<IssueCategory | null>(null);
  const [competition, setCompetition] = useState(false);
  const [match, setMatch] = useState("");
  const [description, setDescription] = useState("");
  const [details, setDetails] = useState(false);
  const [robotId, setRobotId] = useState(robots.find((r) => !r.archived)?.id ?? "");
  const [showFixed, setShowFixed] = useState(false);

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) toast(r.error ?? "Something went wrong", "error");
    });

  function log() {
    const value = text.trim();
    if (!value) return;
    setText("");
    setCategory(null);
    setDescription("");
    setDetails(false);
    run(() => logIssueAction({ text: value, robotId: robotId || null, category, competition, match, description }));
  }

  const robotName = (id: string | null) => robots.find((r) => r.id === id)?.name;
  const open = issues.filter((i) => !i.fixed);
  const shown = (showFixed ? issues : open).filter((i) => !filter || i.category === filter);

  return (
    <div className="mx-auto w-full max-w-3xl px-3 py-6 md:px-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          log();
        }}
        className="flex flex-wrap gap-2"
      >
        <Input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="What broke? e.g. Intake jammed"
          maxLength={500}
          aria-label="Issue"
          className="min-w-48 flex-1"
        />
        {robots.length > 0 && (
          <Select value={robotId} onChange={(e) => setRobotId(e.target.value)} aria-label="Robot" className="w-36">
            <option value="">No robot</option>
            {robots.filter((r) => !r.archived).map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        )}
        <Button type="submit" variant="primary" disabled={!text.trim()}>
          Log
        </Button>
        <div role="group" aria-label="Type of problem" className="flex w-full flex-wrap gap-1.5">
          {ISSUE_CATEGORIES.map((c) => (
            <Chip key={c} active={category === c} onClick={() => setCategory(category === c ? null : c)}>
              {ISSUE_CATEGORY_LABELS[c]}
            </Chip>
          ))}
        </div>
        <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2">
          <label className="flex items-center gap-1.5 text-xs text-fg-2">
            <input type="checkbox" checked={competition} onChange={(e) => setCompetition(e.target.checked)} />
            Competition
          </label>
          {competition && <Input value={match} onChange={(e) => setMatch(e.target.value)} placeholder="Match number" maxLength={30} aria-label="Match" className="w-36" />}
          {!details && (
            <button type="button" onClick={() => setDetails(true)} className="text-xs text-fg-3 hover:text-fg">
              Add details
            </button>
          )}
        </div>
        {details && (
          <Textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Details (optional): what happened, what you tried"
            maxLength={2000}
            rows={3}
            aria-label="Details"
            className="w-full"
          />
        )}
      </form>

      <div className="flex items-center justify-between pt-5 pb-1.5">
        <p className="text-xs font-semibold tracking-wide text-fg-3 uppercase">{open.length} open</p>
        <label className="flex items-center gap-1.5 text-xs text-fg-3">
          <input type="checkbox" checked={showFixed} onChange={(e) => setShowFixed(e.target.checked)} />
          Show fixed
        </label>
      </div>

      <div role="group" aria-label="Filter by type" className="flex flex-wrap gap-1.5 pb-2">
        {ISSUE_CATEGORIES.map((c) => (
          <Chip key={c} active={filter === c} onClick={() => setFilter(filter === c ? null : c)}>
            {ISSUE_CATEGORY_LABELS[c]}
          </Chip>
        ))}
      </div>

      {shown.length === 0 ? (
        <EmptyState title="Nothing broken" body="Log issues as they happen, so the next build session knows what to fix." />
      ) : (
        <ul className="border-y border-line md:rounded-md md:border-x">
          {shown.map((i) => (
            <Row key={i.id} issue={i} robot={robotName(i.robotId)} run={run} />
          ))}
        </ul>
      )}
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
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

type Run = (fn: () => Promise<{ ok: boolean; error?: string }>) => void;
const isImage = (url: string) => /\.(png|jpe?g|gif|webp)(\?|#|$)/i.test(url);

function Row({ issue, robot, run }: { issue: Issue; robot?: string; run: Run }) {
  const ws = useWorkspace();
  const toast = useToast();
  const { openTask } = useTaskDialog();
  const trigger = useRef<HTMLButtonElement>(null);
  const [fixing, setFixing] = useState(false);
  const [fix, setFix] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const author = ws.lookup.user(issue.createdBy)?.displayName;
  const canDelete = useCan("task:write") || issue.createdBy === ws.me.uid;
  const meta = [robot, issue.competition ? (issue.match ? `Match ${issue.match}` : "Competition") : "", author, new Date(issue.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })].filter(Boolean).join(" · ");

  const toggle = () => {
    if (issue.fixed) return run(() => setIssueFixedAction(issue.id, false));
    setFixing(true);
  };
  const markFixed = () => {
    setFixing(false);
    run(() => setIssueFixedAction(issue.id, true, fix));
    setFix("");
  };
  const addLink = () => {
    const url = (link ?? "").trim();
    setLink(null);
    if (url) run(() => addIssueMediaAction(issue.id, { url }));
  };
  const camera = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  useEffect(() => {
    if (driveUploadEnabled) preloadDriveSignIn().catch(() => {});
  }, []);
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
    <li className="group flex flex-col gap-2 border-b border-line px-3 py-2.5 last:border-b-0 md:px-4">
      <div className="flex items-center gap-3">
        <button
          type="button"
          role="checkbox"
          aria-checked={issue.fixed}
          aria-label={issue.fixed ? "Mark as open" : "Mark as fixed"}
          onClick={toggle}
          className={cn("grid size-4 shrink-0 place-items-center rounded-full border", issue.fixed ? "border-accent bg-accent text-accent-fg" : "border-line-strong hover:border-accent")}
        >
          {issue.fixed && <Check className="size-3" />}
        </button>
        <div className="min-w-0 flex-1">
          <p className={cn("text-sm", issue.fixed && "text-fg-3 line-through")}>{issue.text}</p>
          <p className="flex items-center gap-1 text-xs text-fg-3">
            <select
              aria-label="Type of problem"
              value={issue.category ?? ""}
              onChange={(e) => run(() => setIssueCategoryAction(issue.id, e.target.value || null))}
              className={cn("field-sizing-content cursor-pointer rounded bg-transparent outline-none hover:bg-hover focus-visible:bg-hover", issue.category ? "font-medium text-fg-2" : "text-fg-3")}
            >
              <option value="">No tag</option>
              {ISSUE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {ISSUE_CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
            <span className="truncate">{meta && `· ${meta}`}</span>
          </p>
        </div>
        {issue.taskId ? (
          <Button size="sm" variant="ghost" onClick={() => openTask(issue.taskId!)}>
            Task <ArrowRight />
          </Button>
        ) : (
          !issue.fixed && (
            <>
              <button ref={trigger} type="button" popoverTarget={`convert-${issue.id}`} className={buttonClass("ghost", "sm", "opacity-60 group-hover:opacity-100")}>
                Make task
              </button>
              <Popover id={`convert-${issue.id}`} anchor={() => trigger.current} placement="bottom-end" className="w-44">
                {(close) =>
                  ws.subteams.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className="flex h-7 w-full items-center gap-2 rounded px-2 text-left hover:bg-hover"
                      onClick={() => {
                        close();
                        run(() => convertIssueAction(issue.id, s.id));
                      }}
                    >
                      <SubteamDot color={s.color} />
                      <span className="truncate">{s.name}</span>
                    </button>
                  ))
                }
              </Popover>
            </>
          )
        )}
        {canDelete && (
          <Button size="icon" variant="ghost" aria-label="Delete issue" onClick={() => run(() => deleteIssueAction(issue.id))} className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100">
            <Trash2 />
          </Button>
        )}
      </div>

      {fixing && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            markFixed();
          }}
          className="ml-7 flex gap-2"
        >
          <Input autoFocus value={fix} onChange={(e) => setFix(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setFixing(false)} placeholder="What fixed it? (optional)" maxLength={1000} aria-label="What fixed it" />
          <Button type="submit" variant="primary">
            Fixed
          </Button>
        </form>
      )}
      <Note issue={issue} run={run} />
      {issue.fixed && issue.fix && (
        <p className="ml-7 text-sm text-fg-2">
          <span className="font-medium text-fg">Fix:</span> {issue.fix}
        </p>
      )}

      <div className="ml-7 flex flex-wrap items-center gap-2">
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
            <Input autoFocus value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setLink(null)} placeholder="Paste a link to a photo or video" aria-label="Media link" />
            <Button type="submit">Add</Button>
          </form>
        )}
      </div>
    </li>
  );
}

/** Optional details under an issue; click to write or change them, click away to save. */
function Note({ issue, run }: { issue: Issue; run: Run }) {
  const [text, setText] = useState<string | null>(null);
  const save = () => {
    const value = (text ?? "").trim();
    setText(null);
    if (value !== issue.description) run(() => setIssueNoteAction(issue.id, value));
  };
  if (text !== null)
    return (
      <Textarea
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Escape" && setText(null)}
        placeholder="Details or notes"
        maxLength={2000}
        rows={3}
        aria-label="Details"
        className="ml-7 w-[calc(100%-1.75rem)]"
      />
    );
  return issue.description ? (
    <button type="button" onClick={() => setText(issue.description)} className="ml-7 text-left text-sm whitespace-pre-wrap text-fg-2 hover:text-fg" title="Edit details">
      {issue.description}
    </button>
  ) : (
    <button type="button" onClick={() => setText("")} className="ml-7 self-start text-xs text-fg-3 hover:text-fg">
      Add details
    </button>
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
        className="absolute -top-1.5 -right-1.5 hidden size-4 place-items-center rounded-full bg-surface text-fg-3 shadow group-hover/media:grid hover:text-danger"
      >
        <X className="size-3" />
      </button>
    </span>
  );
}
