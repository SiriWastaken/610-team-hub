"use client";

import { Check, Copy, Send } from "lucide-react";
import { useState, useTransition } from "react";
import { discordPreviewAction, discordSendAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";

type Preview = { text: string; target: "bot" | "webhook" | "none" };

/** Builds the subteam's outstanding-task summary on the server, then copies it or posts it to Discord. */
export function DiscordShareButton({ subteamId, subteamName }: { subteamId: string; subteamName: string }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [loading, startLoading] = useTransition();
  const [sending, startSending] = useTransition();

  function show() {
    setOpen(true);
    setPreview(null);
    setError(null);
    setCopied(false);
    startLoading(async () => {
      const r = await discordPreviewAction(subteamId);
      if (r.ok) setPreview(r.data);
      else setError(r.error);
    });
  }

  async function copy() {
    if (!preview) return;
    try {
      await navigator.clipboard.writeText(preview.text);
    } catch {
      // Clipboard API needs a secure context; fall back to selecting the text for manual copy.
      const el = document.getElementById("discord-summary") as HTMLTextAreaElement | null;
      el?.select();
      if (!document.execCommand("copy")) return toast("Copy failed. Select the text and copy it manually.", "error");
    }
    setCopied(true);
    toast("Summary copied. Paste it into Discord.");
  }

  function send() {
    startSending(async () => {
      const r = await discordSendAction(subteamId);
      if (!r.ok) return toast(r.error, "error");
      toast(`Sent ${subteamName} summary to Discord`);
      setOpen(false);
    });
  }

  return (
    <>
      <Button size="sm" onClick={show}>
        <Send />
        <span className="hidden sm:inline">Share</span>
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Share ${subteamName} tasks`}
        size="lg"
        footer={
          <>
            <span className="mr-auto text-xs text-fg-3">
              {preview?.target === "bot" && "Posts with the team bot to this subteam's channel."}
              {preview?.target === "webhook" && "Posts to the configured Discord webhook channel."}
              {preview?.target === "none" && "Discord sending is not configured, so copy and paste instead."}
            </span>
            <Button onClick={copy} disabled={!preview}>
              {copied ? <Check /> : <Copy />}
              {copied ? "Copied" : "Copy"}
            </Button>
            {preview && preview.target !== "none" && (
              <Button variant="primary" onClick={send} disabled={sending}>
                <Send />
                {sending ? "Sending…" : "Send to Discord"}
              </Button>
            )}
          </>
        }
      >
        {loading && <p className="text-sm text-fg-3">Building summary…</p>}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        {preview && (
          <textarea
            id="discord-summary"
            readOnly
            value={preview.text}
            aria-label="Summary preview"
            rows={14}
            className="w-full resize-none rounded-md border border-line bg-canvas p-3 font-mono text-xs leading-relaxed text-fg-2 outline-none focus:border-accent"
          />
        )}
      </Dialog>
    </>
  );
}
