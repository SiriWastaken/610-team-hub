"use client";

import { Check, RotateCcw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useTransition } from "react";
import { deleteFeedbackAction, resolveFeedbackAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { SectionHeading } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { formatTimestamp } from "@/lib/dates";
import type { Feedback } from "@/lib/feedback";

export function FeedbackPanel({ items }: { items: Feedback[] }) {
  const toast = useToast();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean } & { error?: string }>) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) toast(r.error ?? "Something went wrong", "error");
    });
  const open = items.filter((f) => !f.resolved).length;

  return (
    <section id="feedback">
      <SectionHeading>Feedback{open > 0 ? ` (${open} open)` : ""}</SectionHeading>
      {items.length === 0 ? (
        <p className="text-sm text-fg-2">Nothing yet. Everyone sees a “Send feedback” link at the bottom of each page.</p>
      ) : (
        <ul className="border-y border-line md:rounded-md md:border-x">
          {items.map((f) => (
            <li key={f.id} className="flex items-start gap-3 border-b border-line px-3 py-2 text-sm last:border-b-0">
              <div className={f.resolved ? "min-w-0 flex-1 opacity-50" : "min-w-0 flex-1"}>
                <p className="whitespace-pre-wrap break-words">{f.message}</p>
                <p className="mt-0.5 text-xs text-fg-3">
                  {f.byName} · {formatTimestamp(f.createdAt)} ·{" "}
                  <Link href={f.page || "/"} className="underline">
                    {f.page || "/"}
                  </Link>
                </p>
              </div>
              <Button size="icon" variant="ghost" disabled={pending} title={f.resolved ? "Reopen" : "Mark resolved"} onClick={() => run(() => resolveFeedbackAction(f.id, !f.resolved))}>
                {f.resolved ? <RotateCcw /> : <Check />}
              </Button>
              <Button size="icon" variant="ghost" disabled={pending} title="Delete" onClick={() => run(() => deleteFeedbackAction(f.id))}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
