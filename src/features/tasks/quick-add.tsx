"use client";

import { Plus } from "lucide-react";
import { useState, useTransition } from "react";
import { createTaskAction } from "@/app/actions";
import { cn } from "@/components/ui/cn";
import { useToast } from "@/components/ui/toast";
import type { TaskStatus } from "@/lib/domain";

/** Type a title, press Enter, done. Stays open for the next one; Escape or an empty blur closes it. */
export function QuickAdd({ subteamId, status, className }: { subteamId: string; status?: TaskStatus; className?: string }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [pending, startTransition] = useTransition();

  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn("flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm text-fg-3 hover:bg-hover hover:text-fg", className)}
      >
        <Plus className="size-3.5" />
        Add task
      </button>
    );

  return (
    <form
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        const value = title.trim();
        if (!value) return;
        startTransition(async () => {
          const r = await createTaskAction({ title: value, subteamId, status });
          if (!r.ok) return toast(r.error, "error");
          setTitle("");
        });
      }}
    >
      <input
        autoFocus
        aria-label="New task title"
        placeholder="Task title, then Enter"
        value={title}
        readOnly={pending}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setTitle("");
            setOpen(false);
          }
        }}
        onBlur={() => !title.trim() && setOpen(false)}
        className="h-8 w-full rounded-md border border-accent bg-surface px-2 text-sm outline-none placeholder:text-fg-3"
      />
    </form>
  );
}
