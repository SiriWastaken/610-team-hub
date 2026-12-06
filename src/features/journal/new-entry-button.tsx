"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { createJournalAction } from "@/app/actions";
import { useWorkspace } from "@/components/shell/workspace";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

export function NewEntryButton({ variant = "secondary", folder }: { variant?: "primary" | "secondary"; folder?: string }) {
  const { today } = useWorkspace();
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const create = () =>
    start(async () => {
      const r = await createJournalAction({ date: today, title: "", body: "", folder: folder ?? "" });
      if (!r.ok) return toast(r.error, "error");
      router.push(`/journal/${r.data}`);
    });
  if (folder)
    return (
      <button
        type="button"
        aria-label={`New entry in ${folder}`}
        disabled={pending}
        onClick={create}
        className="grid size-5 place-items-center rounded text-fg-3 opacity-0 group-hover/folder:opacity-100 hover:bg-active hover:text-fg focus-visible:opacity-100"
      >
        <Plus className="size-3.5" />
      </button>
    );
  return (
    <Button size="sm" variant={variant} disabled={pending} onClick={create}>
      <Plus />
      New entry
    </Button>
  );
}
