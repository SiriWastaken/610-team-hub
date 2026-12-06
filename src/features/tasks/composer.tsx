"use client";

import { X } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { createTaskAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import type { TaskStatus } from "@/lib/domain";

/**
 * Trello-style card composer: a title is all it takes. Enter adds the card and keeps the composer open
 * below it for the next one; Escape, the close button, or leaving it empty closes it.
 */
export function Composer({
  subteamId,
  status,
  order,
  onCreated,
  onClose,
}: {
  subteamId: string;
  status: TaskStatus;
  order: number;
  onCreated: (order: number) => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [pending, startTransition] = useTransition();
  const input = useRef<HTMLTextAreaElement>(null);

  // Clears and moves on immediately, so fast typists can enter card after card without waiting on the server.
  const submit = () => {
    const value = title.trim();
    if (!value) return;
    setTitle("");
    onCreated(order);
    requestAnimationFrame(() => input.current?.focus());
    startTransition(async () => {
      const r = await createTaskAction({ title: value, subteamId, status, order });
      if (!r.ok) {
        toast(r.error, "error");
        setTitle((t) => t || value);
      }
    });
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget) && !title.trim() && !pending) onClose();
      }}
      className="flex flex-col gap-1.5"
    >
      <textarea
        ref={input}
        autoFocus
        aria-label="New task title"
        placeholder="Enter a title for this task"
        rows={2}
        value={title}
        onChange={(e) => setTitle(e.target.value.replace(/\n/g, ""))}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          } else if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
        }}
        className="w-full resize-none rounded-md border border-accent bg-surface px-2.5 py-2 text-sm leading-snug shadow-[0_1px_1px_rgb(0_0_0/0.04)] outline-none placeholder:text-fg-3"
      />
      <div className="flex items-center gap-1">
        <Button type="submit" variant="primary" size="sm" disabled={!title.trim()}>
          Add task
        </Button>
        <Button type="button" variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
          <X />
        </Button>
      </div>
    </form>
  );
}
