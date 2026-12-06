"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { createJournalAction } from "@/app/actions";
import { useWorkspace } from "@/components/shell/workspace";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

export function NewEntryButton({ variant = "secondary" }: { variant?: "primary" | "secondary" }) {
  const { today } = useWorkspace();
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant={variant}
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await createJournalAction({ date: today, title: "", body: "" });
          if (!r.ok) return toast(r.error, "error");
          router.push(`/journal/${r.data}`);
        })
      }
    >
      <Plus />
      New entry
    </Button>
  );
}
