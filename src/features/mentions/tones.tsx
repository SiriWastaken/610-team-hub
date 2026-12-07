"use client";

import { useWorkspace } from "@/components/shell/workspace";
import { ROLE_TONE } from "@/lib/mentions";

/**
 * Colours every mention on the page from live data: people by role, tasks by subteam. A stylesheet keyed
 * by id, so chips already drawn by an editor pick up a new task or a role change without redrawing.
 */
export function MentionTones() {
  const ws = useWorkspace();
  const rules = [
    ...ws.users.map((u) => `.mention[data-id="user:${u.uid}"]{--tone:var(--sub-${ROLE_TONE[u.role]})}`),
    ...ws.tasks.map((t) => `.mention[data-id="task:${t.id}"]{--tone:var(--sub-${ws.lookup.subteam(t.subteamId)?.color ?? "slate"})}`),
  ];
  return <style>{rules.join("\n")}</style>;
}
