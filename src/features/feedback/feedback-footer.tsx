"use client";

import { MessageSquare } from "lucide-react";
import { usePathname } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { sendFeedbackAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";

/** One quiet line at the bottom of every page. Click, type, send; the page and sender are captured for you. */
export function FeedbackFooter() {
  const toast = useToast();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();

  function submit(e: FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await sendFeedbackAction({ message, page: path + window.location.search });
      if (!r.ok) return toast(r.error, "error");
      toast("Thanks, feedback sent");
      setMessage("");
      setOpen(false);
    });
  }

  return (
    <div className="relative shrink-0 px-2 pb-1">
      {open && (
        <form onSubmit={submit} className="absolute bottom-full left-2 z-50 mb-1 flex w-72 flex-col gap-2 rounded-md border border-line bg-surface p-2 shadow-lg">
          <Textarea
            autoFocus
            rows={2}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
            }}
            placeholder="What's broken or could be better? (Cmd+Enter to send)"
            aria-label="Feedback"
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={pending || !message.trim()}>
              Send
            </Button>
          </div>
        </form>
      )}
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex h-7 w-full items-center gap-2.5 rounded-md px-2 text-sm text-fg-3 hover:bg-hover hover:text-fg">
          <MessageSquare className="size-4" />
          Send feedback
        </button>
    </div>
  );
}
