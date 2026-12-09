"use client";

import { MessageCircle } from "lucide-react";
import { useState, useTransition } from "react";
import { createDiscordLinkCodeAction, unlinkDiscordAction } from "@/app/actions";
import { useWorkspace } from "@/components/shell/workspace";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";

/** Sidebar button for tying this account to a Discord account, so the bot can ping them and act as them. */
export function DiscordLinkButton() {
  const { me } = useWorkspace();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!me.discord.enabled) return null;

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, done: () => void) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return toast(r.error ?? "Something went wrong", "error");
      done();
    });

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setCode(null);
          setOpen(true);
        }}
        className="grid size-7 place-items-center rounded-md text-fg-3 hover:bg-hover hover:text-fg"
        aria-label="Discord"
        title={me.discord.linked ? "Discord linked" : "Link Discord"}
      >
        <MessageCircle className="size-4" />
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Discord"
        size="sm"
        footer={
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Close
          </Button>
        }
      >
        {me.discord.linked ? (
          <div className="flex flex-col gap-3 text-sm">
            <p>Your Discord account is linked. The bot pings you when you are assigned or mentioned, and you can use /tasks mine, /tasks add and /tasks done there.</p>
            <Button className="self-start" disabled={pending} onClick={() => run(unlinkDiscordAction, () => toast("Unlinked"))}>
              Unlink
            </Button>
          </div>
        ) : code ? (
          <div className="flex flex-col gap-3 text-sm">
            <p>In Discord, run this in any channel the bot can see. The code works once, for 10 minutes.</p>
            <p className="rounded-md bg-sidebar px-3 py-2 font-mono">
              /link code: <span className="font-semibold">{code}</span>
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3 text-sm">
            <p>Link your Discord account to get pinged for your tasks and to add or finish them from Discord.</p>
            <Button
              variant="primary"
              className="self-start"
              disabled={pending}
              onClick={() => run(async () => {
                const r = await createDiscordLinkCodeAction();
                if (r.ok) setCode(r.data);
                return r;
              }, () => {})}
            >
              Get a code
            </Button>
          </div>
        )}
      </Dialog>
    </>
  );
}
