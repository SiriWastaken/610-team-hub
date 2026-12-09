"use client";

import { ArrowRight, Check, Image as ImageIcon, StickyNote, Trash2 } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { convertIssueAction, deleteIssueAction, logIssueAction, setIssueFixedAction } from "@/app/(app)/issues/actions";
import { useCan, useWorkspace } from "@/components/shell/workspace";
import { Button, buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Input, Select, Textarea } from "@/components/ui/field";
import { SubteamDot } from "@/components/ui/icons";
import { EmptyState } from "@/components/ui/misc";
import { Popover } from "@/components/ui/popover";
import { useToast } from "@/components/ui/toast";
import { useTaskDialog } from "@/features/tasks/task-dialog";
import { ISSUE_CATEGORIES, ISSUE_CATEGORY_LABELS, type Issue, type IssueCategory } from "@/lib/issues";
import { IssueDetail } from "./issue-detail";
import { CategoryChips, Chip, Tags, toggle, type Robot, type Run } from "./issue-bits";

/** Type, press Enter: the issue is logged and the box is ready for the next one. Click an issue to open it. */
export function IssuesView({ issues, robots }: { issues: Issue[]; robots: Robot[] }) {
  const toast = useToast();
  const [, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [categories, setCategories] = useState<IssueCategory[]>([]);
  const [filter, setFilter] = useState<IssueCategory[]>([]);
  const [competition, setCompetition] = useState(false);
  const [match, setMatch] = useState("");
  const [description, setDescription] = useState("");
  const [details, setDetails] = useState(false);
  const [robotId, setRobotId] = useState(robots.find((r) => !r.archived)?.id ?? "");
  const [showFixed, setShowFixed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const run: Run = (fn) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) toast(r.error ?? "Something went wrong", "error");
    });

  function log() {
    const value = text.trim();
    if (!value) return;
    run(() => logIssueAction({ text: value, robotId: robotId || null, categories, competition, match, description }));
    setText("");
    setCategories([]);
    setDescription("");
    setDetails(false);
    input.current?.focus();
  }

  const robotName = (id: string | null) => robots.find((r) => r.id === id)?.name;
  const pool = showFixed ? issues : issues.filter((i) => !i.fixed);
  // Several tags on: an issue shows if it has any of them.
  const shown = filter.length ? pool.filter((i) => i.categories.some((c) => filter.includes(c))) : pool;
  const count = (c: IssueCategory) => pool.filter((i) => i.categories.includes(c)).length;
  const opened = issues.find((i) => i.id === openId);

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
          ref={input}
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
        <CategoryChips label="Type of problem" value={categories} onChange={setCategories} />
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
            onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === "Enter" && log()}
            placeholder="Details (optional): what happened, what you tried"
            maxLength={2000}
            rows={3}
            aria-label="Details"
            className="w-full"
          />
        )}
      </form>

      <div className="flex items-center justify-between pt-5 pb-1.5">
        <p className="text-xs font-semibold tracking-wide text-fg-3 uppercase">
          {shown.length} {showFixed ? "issues" : "open"}
        </p>
        <label className="flex items-center gap-1.5 text-xs text-fg-3">
          <input type="checkbox" checked={showFixed} onChange={(e) => setShowFixed(e.target.checked)} />
          Show fixed
        </label>
      </div>

      <div role="group" aria-label="Filter by type" className="flex flex-wrap items-center gap-1.5 pb-2">
        {ISSUE_CATEGORIES.map((c) => (
          <Chip key={c} active={filter.includes(c)} onClick={() => setFilter(toggle(filter, c))}>
            {ISSUE_CATEGORY_LABELS[c]} <span className="tabular text-fg-3">{count(c)}</span>
          </Chip>
        ))}
        {filter.length > 0 && (
          <button type="button" onClick={() => setFilter([])} className="ml-1 text-xs text-fg-3 hover:text-fg">
            Clear
          </button>
        )}
      </div>

      {shown.length === 0 ? (
        filter.length ? (
          <EmptyState title="No issues with these tags" body="Clear the filter to see everything." />
        ) : (
          <EmptyState title="Nothing broken" body="Log issues as they happen, so the next build session knows what to fix." />
        )
      ) : (
        <ul className="border-y border-line md:rounded-md md:border-x">
          {shown.map((i) => (
            <Row key={i.id} issue={i} robot={robotName(i.robotId)} run={run} onOpen={() => setOpenId(i.id)} />
          ))}
        </ul>
      )}

      {opened && <IssueDetail key={opened.id} issue={opened} robots={robots} run={run} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function Row({ issue, robot, run, onOpen }: { issue: Issue; robot?: string; run: Run; onOpen: () => void }) {
  const ws = useWorkspace();
  const { openTask } = useTaskDialog();
  const trigger = useRef<HTMLButtonElement>(null);
  const [fixing, setFixing] = useState(false);
  const [fix, setFix] = useState("");
  const author = ws.lookup.user(issue.createdBy)?.displayName;
  const canDelete = useCan("task:write") || issue.createdBy === ws.me.uid;
  const meta = [robot, issue.competition ? (issue.match ? `Match ${issue.match}` : "Competition") : "", author, new Date(issue.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })].filter(Boolean).join(" · ");

  const toggleFixed = () => {
    if (issue.fixed) return run(() => setIssueFixedAction(issue.id, false));
    setFixing(true);
  };
  const markFixed = () => {
    setFixing(false);
    run(() => setIssueFixedAction(issue.id, true, fix));
    setFix("");
  };

  return (
    <li className="group flex flex-col gap-2 border-b border-line px-3 py-2.5 last:border-b-0 hover:bg-hover/50 md:px-4">
      <div className="flex items-center gap-3">
        <button
          type="button"
          role="checkbox"
          aria-checked={issue.fixed}
          aria-label={issue.fixed ? "Mark as open" : "Mark as fixed"}
          onClick={toggleFixed}
          className={cn("grid size-4 shrink-0 place-items-center rounded-full border", issue.fixed ? "border-accent bg-accent text-accent-fg" : "border-line-strong hover:border-accent")}
        >
          {issue.fixed && <Check className="size-3" />}
        </button>
        <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={cn("text-sm", issue.fixed && "text-fg-3 line-through")}>{issue.text}</span>
            <Tags categories={issue.categories} />
            {issue.description && <StickyNote className="size-3.5 text-fg-3" aria-label="Has details" />}
            {issue.media.length > 0 && (
              <span className="flex items-center gap-0.5 text-xs text-fg-3" aria-label={`${issue.media.length} photos or videos`}>
                <ImageIcon className="size-3.5" />
                {issue.media.length}
              </span>
            )}
          </span>
          <span className="block truncate text-xs text-fg-3">{meta}</span>
        </button>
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
      {issue.fixed && issue.fix && (
        <p className="ml-7 text-sm text-fg-2">
          <span className="font-medium text-fg">Fix:</span> {issue.fix}
        </p>
      )}
    </li>
  );
}
