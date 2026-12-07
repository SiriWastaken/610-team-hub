"use client";

import { AtSign, Bell, NotebookPen, SquareKanban } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useTransition } from "react";
import { markAllMentionsReadAction } from "@/app/actions";
import { useTaskDialog } from "@/features/tasks/task-dialog";
import { formatTimestamp } from "@/lib/dates";
import { Popover } from "@/components/ui/popover";
import { useWorkspace } from "./workspace";

/** The bell at the top right: who mentioned you, in what. Opening one clears it; opening the entry or card does too. */
export function NotificationsBell() {
  const { mentions } = useWorkspace();
  const { openTask } = useTaskDialog();
  const router = useRouter();
  const button = useRef<HTMLButtonElement>(null);
  const [pending, startTransition] = useTransition();
  const count = mentions.length;

  return (
    <>
      <button
        ref={button}
        type="button"
        popoverTarget="notifications"
        aria-label={count ? `Notifications, ${count} unread` : "Notifications"}
        title="Notifications"
        className="relative grid size-8 place-items-center rounded-md text-fg-2 hover:bg-hover hover:text-fg"
      >
        <Bell className="size-4" />
        {count > 0 && (
          <span className="tabular absolute top-1 right-0.5 grid h-3.5 min-w-3.5 place-items-center rounded-full bg-accent px-1 text-[10px] leading-none font-semibold text-accent-fg">
            {count > 9 ? "9+" : count}
          </span>
        )}
      </button>
      <Popover id="notifications" anchor={() => button.current} placement="bottom-end" aria-label="Notifications" className="w-80 p-0">
        {(close) => (
          <>
            <div className="flex h-10 items-center border-b border-line pr-1.5 pl-3">
              <h2 className="text-sm font-semibold">Notifications</h2>
              {count > 0 && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => startTransition(async () => void (await markAllMentionsReadAction()))}
                  className="ml-auto h-7 rounded-md px-2 text-xs text-fg-2 hover:bg-hover hover:text-fg"
                >
                  Mark all read
                </button>
              )}
            </div>
            {count === 0 ? (
              <p className="flex flex-col items-center gap-1 px-4 py-8 text-center text-sm text-fg-3">
                <AtSign className="size-5" />
                Nothing new. When someone mentions you, it shows up here.
              </p>
            ) : (
              <ul className="scroll-quiet max-h-96 overflow-y-auto p-1">
                {mentions.map((m) => (
                  <li key={m.id}>
                    <button
                      type="button"
                      onClick={() => {
                        close();
                        if (m.kind === "task") openTask(m.targetId);
                        else router.push(`/journal/${m.targetId}`);
                      }}
                      className="flex w-full items-start gap-2.5 rounded-md px-2 py-2 text-left hover:bg-hover"
                    >
                      <span className="mt-0.5 text-fg-3 [&_svg]:size-4">{m.kind === "task" ? <SquareKanban /> : <NotebookPen />}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm">
                          <span className="font-medium">{m.byName}</span> mentioned you in{" "}
                          <span className="font-medium">{m.title || "Untitled"}</span>
                        </span>
                        <span className="block text-xs text-fg-3">
                          {m.kind === "task" ? "Card" : "Journal"} · {formatTimestamp(m.createdAt)}
                        </span>
                      </span>
                      <span className="mt-1.5 size-2 shrink-0 rounded-full bg-accent" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Popover>
    </>
  );
}
