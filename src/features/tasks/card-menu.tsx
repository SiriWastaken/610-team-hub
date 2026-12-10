"use client";

import type { VirtualElement } from "@floating-ui/dom";
import { CalendarDays, Copy, Link2, PanelTopOpen, Trash2, UserPlus } from "lucide-react";
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { createTaskAction, deleteTaskAction, joinTaskAction, updateTaskAction } from "@/app/actions";
import { useCan, useWorkspace } from "@/components/shell/workspace";
import { cn } from "@/components/ui/cn";
import { PriorityIcon, StatusIcon } from "@/components/ui/icons";
import { Popover } from "@/components/ui/popover";
import { useToast } from "@/components/ui/toast";
import { PRIORITY_LABELS, STATUS_LABELS, TASK_PRIORITIES, TASK_STATUSES, type Task, type TaskStatus } from "@/lib/domain";
import { useTaskDialog } from "./task-dialog";

export const CARD_MENU_ID = "card-menu";

/** Where a card's menu opens: at the pointer for a right-click, under the card from the keyboard. */
export type CardMenuTarget = { task: Task; anchor: Element | VirtualElement; returnFocus: HTMLElement | null; orderAfter: number };

export const pointAt = (x: number, y: number): VirtualElement => ({
  getBoundingClientRect: () => ({ x, y, left: x, top: y, right: x, bottom: y, width: 0, height: 0 }),
});

/** A link that opens this card on its board. */
export const cardLink = (task: Task) => `${location.origin}/subteams/${task.subteamId}?task=${task.id}`;

/** Moves focus through the menu's items with the arrow keys, Home and End. */
function onMenuKeys(e: KeyboardEvent<HTMLElement>) {
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>("[role^=menuitem]:not(:disabled)")];
  const at = items.indexOf(document.activeElement as HTMLElement);
  const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  items[(next + items.length) % items.length]?.focus();
}

/** The card's right-click menu, like Trello's: open, people, dates, status, priority, duplicate, link, delete. */
export function CardMenu({ target, onMove }: { target: CardMenuTarget | null; onMove: (task: Task, status: TaskStatus) => void }) {
  return (
    <Popover
      id={CARD_MENU_ID}
      anchor={() => target?.anchor ?? null}
      onToggle={(open) => {
        if (open) requestAnimationFrame(() => document.getElementById(CARD_MENU_ID)?.querySelector<HTMLElement>("[role^=menuitem]")?.focus());
        // Escape or a pick hands focus back to the card; a click elsewhere leaves it where it went.
        if (!open && target?.returnFocus && (document.activeElement === document.body || !document.activeElement)) target.returnFocus.focus();
      }}
      role="menu"
      aria-label={target ? `Actions for ${target.task.title}` : "Card actions"}
      onKeyDown={onMenuKeys}
      className="w-60 p-1"
    >
      {(close) => target && <Items key={target.task.id} target={target} close={close} onMove={onMove} />}
    </Popover>
  );
}

function Items({ target, close, onMove }: { target: CardMenuTarget; close: () => void; onMove: (task: Task, status: TaskStatus) => void }) {
  const { task, orderAfter } = target;
  const ws = useWorkspace();
  const toast = useToast();
  const { openTask } = useTaskDialog();
  const canEdit = useCan("task:write");
  const canJoin = useCan("task:join");
  const [confirming, setConfirming] = useState(false);
  const run = (fn: () => unknown) => () => {
    close();
    void fn();
  };
  const report = async (p: Promise<{ ok: boolean; error?: string }>, done?: string) => {
    const r = await p;
    if (!r.ok) toast(r.error ?? "Something went wrong", "error");
    else if (done) toast(done);
  };

  if (confirming)
    return (
      <div className="flex flex-col gap-2 p-2">
        <p className="text-sm">Delete this task and its comments?</p>
        <div className="flex gap-1.5">
          <button
            type="button"
            role="menuitem"
            autoFocus
            onClick={run(() => report(deleteTaskAction(task.id), "Task deleted"))}
            className="h-7 rounded-md bg-danger px-2.5 text-xs font-medium text-white hover:opacity-90"
          >
            Delete
          </button>
          <button type="button" role="menuitem" onClick={() => setConfirming(false)} className="h-7 rounded-md px-2.5 text-xs font-medium text-fg-2 hover:bg-hover">
            Keep
          </button>
        </div>
      </div>
    );

  const onCard = task.assigneeIds.includes(ws.me.uid);
  return (
    <>
      <Item icon={<PanelTopOpen />} onClick={run(() => openTask(task.id))}>
        Open card
      </Item>
      {canEdit ? (
        <Item icon={<UserPlus />} onClick={run(() => openTask(task.id, "members"))}>
          Change members
        </Item>
      ) : (
        canJoin &&
        !onCard && (
          <Item icon={<UserPlus />} onClick={run(() => report(joinTaskAction(task.id), "You joined the card"))}>
            Join card
          </Item>
        )
      )}
      {canEdit && (
        <Item icon={<CalendarDays />} onClick={run(() => openTask(task.id, "dates"))}>
          Edit dates
        </Item>
      )}
      {canEdit && (
        <>
          <Divider label="Move to" />
          {TASK_STATUSES.map((s) => (
            <Item key={s} radio checked={task.status === s} icon={<StatusIcon status={s} />} onClick={run(() => onMove(task, s))}>
              {STATUS_LABELS[s]}
            </Item>
          ))}
          <Divider label="Priority" />
          <div role="group" aria-label="Priority" className="grid grid-cols-4 gap-0.5 px-0.5">
            {[...TASK_PRIORITIES].reverse().map((p) => (
              <button
                key={p}
                type="button"
                role="menuitemradio"
                aria-checked={task.priority === p}
                onClick={run(() => task.priority !== p && report(updateTaskAction(task.id, { priority: p })))}
                className={cn(
                  "flex flex-col items-center gap-1 rounded-md py-1.5 text-2xs text-fg-2 outline-none hover:bg-hover focus-visible:bg-hover",
                  task.priority === p && "bg-active font-medium text-fg",
                )}
              >
                <PriorityIcon priority={p} />
                {PRIORITY_LABELS[p]}
              </button>
            ))}
          </div>
          <Divider />
          <Item
            icon={<Copy />}
            // The server keeps only the editable fields; checklists, attachments and comments stay on the original.
            onClick={run(() => report(createTaskAction({ ...task, order: orderAfter }), "Card duplicated"))}
          >
            Duplicate
          </Item>
        </>
      )}
      {!canEdit && <Divider />}
      <Item
        icon={<Link2 />}
        onClick={run(() =>
          navigator.clipboard.writeText(cardLink(task)).then(
            () => toast("Link copied"),
            () => toast("Could not copy the link", "error"),
          ),
        )}
      >
        Copy link
      </Item>
      {canEdit && (
        <>
          <Divider />
          <Item icon={<Trash2 />} danger onClick={() => setConfirming(true)}>
            Delete
          </Item>
        </>
      )}
    </>
  );
}

function Item({
  icon,
  children,
  onClick,
  danger,
  radio,
  checked,
}: {
  icon: ReactNode;
  children: ReactNode;
  onClick: () => void;
  danger?: boolean;
  radio?: boolean;
  checked?: boolean;
}) {
  return (
    <button
      type="button"
      role={radio ? "menuitemradio" : "menuitem"}
      aria-checked={radio ? checked : undefined}
      onClick={onClick}
      className={cn(
        "flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left text-sm outline-none hover:bg-hover focus-visible:bg-hover [&>svg]:size-4 [&>svg]:shrink-0",
        danger ? "text-danger [&>svg]:text-danger" : !radio && "[&>svg]:text-fg-3",
        checked && "bg-active font-medium",
      )}
    >
      {icon}
      <span className="flex-1 truncate">{children}</span>
    </button>
  );
}

function Divider({ label }: { label?: string }) {
  return label ? (
    <div role="presentation" className="mt-1.5 border-t border-line px-2 pt-2 pb-1 text-2xs font-medium text-fg-3">
      {label}
    </div>
  ) : (
    <div role="separator" className="my-1 border-t border-line" />
  );
}
