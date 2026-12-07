import type { FullWorkspace } from "@/components/shell/workspace";
import type { TaskDefaults } from "@/features/tasks/task-dialog";
import type { Role } from "@/lib/domain";
import { mentionLabel, mentionTone } from "@/lib/mentions";
import { canSee } from "@/lib/permissions";
import { renderMentionMenu, type MentionItem } from "./menu";

/** What the @ menu reads. The editor is created once, so this object is kept current by its owner. */
export type MentionLive = {
  ws: FullWorkspace;
  /** Only people who can read the text are offered. */
  audience: Role;
  /** When set, the menu offers to create a task that does not exist yet. */
  newTask?: (defaults: TaskDefaults) => void;
};

/** A mention node followed by a space, ready for insertContent. */
export const mentionContent = (kind: "user" | "task", id: string, label: string) => [
  { type: "mention", attrs: { id: `${kind}:${id}`, label: mentionLabel(label) } },
  { type: "text", text: " " },
];

/** Options for TipTap's Mention extension, shared by the journal and cards. */
export function mentionOptions(live: MentionLive) {
  return {
    HTMLAttributes: { class: "mention" },
    renderText: ({ node }: { node: { attrs: Record<string, string> } }) => `@${node.attrs.label}`,
    // Coloured when drawn: people by role, tasks by subteam. Tasks drop the @ and lead with a dot instead.
    renderHTML: ({ options, node }: { options: { HTMLAttributes: Record<string, string> }; node: { attrs: Record<string, string> } }) => {
      const id = String(node.attrs.id ?? "");
      const tone = mentionTone(id, live.ws.lookup);
      return ["span", { ...options.HTMLAttributes, style: `--tone: var(--sub-${tone})` }, `${id.startsWith("task:") ? "" : "@"}${node.attrs.label}`] as const;
    },
    suggestion: {
      char: "@",
      allowSpaces: true,
      items: ({ query }: { query: string }): MentionItem[] => {
        const { ws, audience, newTask } = live;
        const q = query.trim().toLowerCase();
        const people = ws.users
          .filter((u) => !u.disabled && canSee(u.role, audience) && u.displayName.toLowerCase().includes(q))
          .slice(0, 4)
          .map((u): MentionItem => ({ kind: "user", id: u.uid, label: u.displayName, photoURL: u.photoURL }));
        const tasks = ws.tasks
          .filter((t) => t.title.toLowerCase().includes(q))
          .sort((a, b) => Number(a.status === "completed") - Number(b.status === "completed"))
          .slice(0, 5)
          .map((t): MentionItem => ({ kind: "task", id: t.id, label: t.title, status: t.status }));
        const exact = ws.tasks.some((t) => t.title.toLowerCase() === q);
        const create: MentionItem[] = newTask && q && !exact ? [{ kind: "create", id: "new", label: query.trim() }] : [];
        return [...people, ...tasks, ...create];
      },
      render: renderMentionMenu,
    },
  };
}
