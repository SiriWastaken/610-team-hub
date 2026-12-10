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
    <footer className="border-t border-line px-3 py-1.5 text-xs text-fg-3 md:px-5">
      {open ? (
        <form onSubmit={submit} className="flex items-start gap-2">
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
            className="flex-1"
          />
          <Button type="submit" variant="primary" disabled={pending || !message.trim()}>
            Send
          </Button>
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
        </form>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 hover:text-fg">
          <MessageSquare className="size-3.5" />
          Send feedback
        </button>
      )}
    </footer>
  );
}
