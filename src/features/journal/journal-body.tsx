"use client";

import { Markdown } from "@tiptap/markdown";
import Collaboration from "@tiptap/extension-collaboration";
import type * as Y from "yjs";
import { Placeholder } from "@tiptap/extensions";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { ListPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { useWorkspace } from "@/components/shell/workspace";
import { useTaskDialog } from "@/features/tasks/task-dialog";
import type { Role } from "@/lib/domain";
import { mentionContent as mention, mentionOptions, type MentionLive } from "@/features/mentions/config";
import type { MentionItem } from "@/features/mentions/menu";
import { journalExtensions } from "./schema";

/**
 * The journal page itself: one editor that formats Markdown as you type (# heading, - list, [] checklist,
 * **bold**). @ mentions people and tasks, or creates a task; selecting text offers "Make task".
 * The text lives in a shared document (`doc`) that everyone editing sees change live. Ctrl/Cmd+Z undoes only
 * your own changes; Ctrl/Cmd+Shift+Z (or Ctrl+Y) redoes them. `onMarkdown` gets the text after every change, yours or anyone's.
 */
export function JournalBody({
  doc,
  onMarkdown,
  editable,
  visibleTo,
  autoFocus,
}: {
  doc: Y.Doc;
  onMarkdown: (md: string) => void;
  editable: boolean;
  /** Only people who can read the entry are offered for mentions. */
  visibleTo: Role;
  autoFocus: boolean;
}) {
  const ws = useWorkspace();
  const { openTask, newTask } = useTaskDialog();
  // The suggestion plugin is created once; it reads current data from this object.
  const [live] = useState<MentionLive>(() => ({ ws, audience: visibleTo, newTask }));
  useEffect(() => {
    Object.assign(live, { ws, audience: visibleTo, newTask });
  });
  const options = mentionOptions(live);

  const editor = useEditor({
    immediatelyRender: false,
    editable,
    autofocus: autoFocus ? "end" : false,
    extensions: [
      ...journalExtensions({
        ...options,
        suggestion: {
          ...options.suggestion,
          command: ({ editor, range, props }) => {
            const item = props as unknown as MentionItem;
            if (item.kind !== "create") return void editor.chain().focus().insertContentAt(range, mention(item.kind, item.id, item.label)).run();
            editor.chain().focus().deleteRange(range).run();
            newTask({
              title: item.label,
              onCreated: (id, title) =>
                editor.chain().focus().insertContentAt(Math.min(range.from, editor.state.doc.content.size - 1), mention("task", id, title)).run(),
            });
          },
        },
      }, { sharedHistory: true }),
      Collaboration.configure({ document: doc }),
      Markdown,
      Placeholder.configure({ placeholder: editable ? "Write here. # for a heading, - for a list, [] for a checklist, @ to mention someone or a task." : "" }),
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
    onUpdate: ({ editor }) => onMarkdown(editor.getMarkdown()),
  });

  useEffect(() => editor?.setEditable(editable), [editor, editable]);

  return (
    <>
      {editor && editable && <MakeTask editor={editor} newTask={newTask} />}
      <EditorContent editor={editor} className="mt-4 flex-1" />
    </>
  );
}

/** Select some text, then turn it into a task: the task link replaces the text. */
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
            // The task link replaces the selected text. If someone else's edit moved the text
            // meanwhile, the link goes where the caret is instead.
            onCreated: (id, title) => {
              const doc = editor.state.doc;
              const still = to <= doc.content.size && doc.textBetween(from, to, " ") === selected;
              const at = still ? { from, to } : editor.state.selection.to;
              editor.chain().focus().insertContentAt(at, mention("task", id, title)).run();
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
