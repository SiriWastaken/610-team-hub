"use client";

import { ArrowRight, Check, Trash2 } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { convertIssueAction, deleteIssueAction, logIssueAction, setIssueFixedAction } from "@/app/(app)/issues/actions";
import { useCan, useWorkspace } from "@/components/shell/workspace";
import { Button, buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Input, Select } from "@/components/ui/field";
import { SubteamDot } from "@/components/ui/icons";
import { EmptyState } from "@/components/ui/misc";
import { Popover } from "@/components/ui/popover";
import { useToast } from "@/components/ui/toast";
import { useTaskDialog } from "@/features/tasks/task-dialog";
import type { Issue } from "@/lib/issues";

type Robot = { id: string; name: string; archived: boolean };

/** Type, press Enter: the issue is logged and the box is ready for the next one. */
export function IssuesView({ issues, robots }: { issues: Issue[]; robots: Robot[] }) {
  const toast = useToast();
  const [, start] = useTransition();
  const [text, setText] = useState("");
  const [match, setMatch] = useState("");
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
    run(() => logIssueAction({ text: value, robotId: robotId || null, match }));
  }

  const robotName = (id: string | null) => robots.find((r) => r.id === id)?.name;
  const open = issues.filter((i) => !i.fixed);
  const shown = showFixed ? issues : open;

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
        <Input value={match} onChange={(e) => setMatch(e.target.value)} placeholder="Match" maxLength={30} aria-label="Match" className="w-24" />
        <Button type="submit" variant="primary" disabled={!text.trim()}>
          Log
        </Button>
      </form>

      <div className="flex items-center justify-between pt-5 pb-1.5">
        <p className="text-xs font-semibold tracking-wide text-fg-3 uppercase">{open.length} open</p>
        <label className="flex items-center gap-1.5 text-xs text-fg-3">
          <input type="checkbox" checked={showFixed} onChange={(e) => setShowFixed(e.target.checked)} />
          Show fixed
        </label>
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

function Row({ issue, robot, run }: { issue: Issue; robot?: string; run: (fn: () => Promise<{ ok: boolean; error?: string }>) => void }) {
  const ws = useWorkspace();
  const { openTask } = useTaskDialog();
  const trigger = useRef<HTMLButtonElement>(null);
  const author = ws.lookup.user(issue.createdBy)?.displayName;
  const canDelete = useCan("task:write") || issue.createdBy === ws.me.uid;
  const meta = [robot, issue.match, author, new Date(issue.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })].filter(Boolean).join(" · ");

  return (
    <li className="group flex items-center gap-3 border-b border-line px-3 py-2.5 last:border-b-0 md:px-4">
      <button
        type="button"
        role="checkbox"
        aria-checked={issue.fixed}
        aria-label={issue.fixed ? "Mark as open" : "Mark as fixed"}
        onClick={() => run(() => setIssueFixedAction(issue.id, !issue.fixed))}
        className={cn("grid size-4 shrink-0 place-items-center rounded-full border", issue.fixed ? "border-accent bg-accent text-accent-fg" : "border-line-strong hover:border-accent")}
      >
        {issue.fixed && <Check className="size-3" />}
      </button>
      <div className="min-w-0 flex-1">
        <p className={cn("text-sm", issue.fixed && "text-fg-3 line-through")}>{issue.text}</p>
        <p className="truncate text-xs text-fg-3">{meta}</p>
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
    </li>
  );
}
