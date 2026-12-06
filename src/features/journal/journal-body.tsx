"use client";

import { Markdown } from "@tiptap/markdown";
import { Placeholder } from "@tiptap/extensions";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { ListPlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useWorkspace } from "@/components/shell/workspace";
import { useTaskDialog } from "@/features/tasks/task-dialog";
import { canSee } from "@/lib/permissions";
import type { Role } from "@/lib/domain";
import { renderMentionMenu, type MentionItem } from "./mention-menu";
import { journalExtensions } from "./schema";

const mention = (kind: "user" | "task", id: string, label: string) => [
  // Labels are stored as `[@ ... label="..."]`, so quotes and square brackets are swapped for look-alikes.
  { type: "mention", attrs: { id: `${kind}:${id}`, label: label.replace(/"/g, "\u201d").replace(/\[/g, "(").replace(/\]/g, ")") } },
  { type: "text", text: " " },
];

/**
 * The journal page itself: one editor that formats Markdown as you type (# heading, - list, [] checklist,
 * **bold**). @ mentions people and tasks, or creates a task; selecting text offers "Make task".
 */
export function JournalBody({
  value,
  onChange,
  editable,
  visibleTo,
  autoFocus,
}: {
  value: string;
  onChange: (md: string) => void;
  editable: boolean;
  /** Only people who can read the entry are offered for mentions. */
  visibleTo: Role;
  autoFocus: boolean;
}) {
  const ws = useWorkspace();
  const { openTask, newTask } = useTaskDialog();
  const emitted = useRef(value);
  // The suggestion plugin is created once; it reads current data from this object.
  const [live] = useState(() => ({ ws, visibleTo, newTask }));
  useEffect(() => {
    Object.assign(live, { ws, visibleTo, newTask });
  });

  const editor = useEditor({
    immediatelyRender: false,
    editable,
    autofocus: autoFocus ? "end" : false,
    content: value,
    contentType: "markdown",
    extensions: [
      ...journalExtensions({
        HTMLAttributes: { class: "mention" },
        renderText: ({ node }) => `@${node.attrs.label}`,
        suggestion: {
          char: "@",
          allowSpaces: true,
          items: ({ query }): MentionItem[] => {
            const { ws, visibleTo } = live;
            const q = query.trim().toLowerCase();
            const people = ws.users
              .filter((u) => !u.disabled && canSee(u.role, visibleTo) && u.displayName.toLowerCase().includes(q))
              .slice(0, 4)
              .map((u): MentionItem => ({ kind: "user", id: u.uid, label: u.displayName, photoURL: u.photoURL }));
            const tasks = ws.tasks
              .filter((t) => t.title.toLowerCase().includes(q))
              .sort((a, b) => Number(a.status === "completed") - Number(b.status === "completed"))
              .slice(0, 5)
              .map((t): MentionItem => ({ kind: "task", id: t.id, label: t.title, status: t.status }));
            const exact = ws.tasks.some((t) => t.title.toLowerCase() === q);
            const create: MentionItem[] = q && !exact ? [{ kind: "create", id: "new", label: query.trim() }] : [];
            return [...people, ...tasks, ...create];
          },
          command: ({ editor, range, props }) => {
            const item = props as unknown as MentionItem;
            if (item.kind !== "create") return void editor.chain().focus().insertContentAt(range, mention(item.kind, item.id, item.label)).run();
            editor.chain().focus().deleteRange(range).run();
            live.newTask({
              title: item.label,
              onCreated: (id, title) =>
                editor.chain().focus().insertContentAt(Math.min(range.from, editor.state.doc.content.size - 1), mention("task", id, title)).run(),
            });
          },
          render: renderMentionMenu,
        },
      }),
      Placeholder.configure({ placeholder: editable ? "Write here. # for a heading, - for a list, [] for a checklist, @ to mention someone or a task." : "" }),
      Markdown,
    ],
    editorProps: {
      attributes: {
        "aria-label": "Entry",
        role: "textbox",
        "aria-multiline": "true",
        class: "markdown min-h-[calc(100dvh-16rem)] outline-none",
      },
      // A task mention opens the task.
      handleClickOn: (_view, _pos, node) => {
        const [kind, id] = String(node.attrs.id ?? "").split(":");
        if (node.type.name !== "mention" || kind !== "task" || !id) return false;
        openTask(id);
        return true;
      },
    },
    onUpdate: ({ editor }) => {
      emitted.current = editor.getMarkdown();
      onChange(emitted.current);
    },
  });

  // Someone else's edits arrive as new Markdown: swap it in without moving the caret more than needed.
  useEffect(() => {
    if (!editor || value === emitted.current || editor.view.composing) return;
    emitted.current = value;
    const { from, to } = editor.state.selection;
    editor.chain().setMeta("addToHistory", false).setContent(value, { emitUpdate: false, contentType: "markdown" }).run();
    const size = editor.state.doc.content.size;
    // ponytail: clamps the old position; text inserted above the caret by someone else shifts it slightly.
    editor.commands.setTextSelection({ from: Math.min(from, size), to: Math.min(to, size) });
  }, [editor, value]);

  useEffect(() => editor?.setEditable(editable), [editor, editable]);

  return (
    <>
      {editor && editable && <MakeTask editor={editor} newTask={newTask} />}
      <EditorContent editor={editor} className="mt-4 flex-1" />
    </>
  );
}

/** Select some text, then turn it into a task linked in its place. */
function MakeTask({ editor, newTask }: { editor: Editor; newTask: ReturnType<typeof useTaskDialog>["newTask"] }) {
  return (
    <BubbleMenu
      editor={editor}
      shouldShow={({ editor, state }) => editor.isEditable && !state.selection.empty && editor.state.doc.textBetween(state.selection.from, state.selection.to).trim().length > 0}
    >
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          const { from, to } = editor.state.selection;
          const selected = editor.state.doc.textBetween(from, to, " ");
          newTask({
            title: selected.trim().slice(0, 200),
            // The note stays; the task link goes right after it. If someone else's edit moved the text
            // meanwhile, the link goes where the caret is instead.
            onCreated: (id, title) => {
              const doc = editor.state.doc;
              const still = to <= doc.content.size && doc.textBetween(from, to, " ") === selected;
              const at = still ? to : editor.state.selection.to;
              editor.chain().focus().insertContentAt(at, [{ type: "text", text: " " }, ...mention("task", id, title)]).run();
            },
          });
        }}
        className="flex items-center gap-1.5 rounded-md border border-line bg-surface px-2 py-1 text-xs font-medium shadow-pop hover:bg-hover"
      >
        <ListPlus className="size-3.5" />
        Make task
      </button>
    </BubbleMenu>
  );
}
