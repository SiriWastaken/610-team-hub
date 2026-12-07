"use client";

import { Extension, type JSONContent } from "@tiptap/core";
import { Mention } from "@tiptap/extension-mention";
import { Placeholder } from "@tiptap/extensions";
import { EditorContent, useEditor } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { useEffect, useRef, useState } from "react";
import { useWorkspace } from "@/components/shell/workspace";
import { cn } from "@/components/ui/cn";
import { useTaskDialog } from "@/features/tasks/task-dialog";
import { mentionTone, splitMentions } from "@/lib/mentions";
import { mentionContent, mentionOptions, type MentionLive } from "./config";
import type { MentionItem } from "./menu";

// Card descriptions and comments stay plain text, line breaks and all. Only mentions are special:
// they are kept as `[@ id="..." label="..."]`, the same as in the journal.

/** Runs a key handler if there is one, and says whether the key was used. */
const run = (handler?: () => void) => {
  if (!handler) return false;
  handler();
  return true;
};

const token = (attrs: Record<string, unknown>) => `[@ id="${attrs.id}" label="${attrs.label}"]`;

function toDoc(text: string): JSONContent {
  return {
    type: "doc",
    content: text.split("\n").map((line) => ({
      type: "paragraph",
      content: splitMentions(line).map((p) =>
        "text" in p ? { type: "text", text: p.text } : { type: "mention", attrs: { id: p.id, label: p.label } },
      ),
    })),
  };
}

/** A text box where @ mentions a person or a task. Cmd or Ctrl+Enter submits; so does Enter with `enterSubmits` (Shift+Enter is a new line). */
export function MentionInput({
  value,
  onChange,
  onSubmit,
  enterSubmits,
  onEscape,
  label,
  placeholder,
  autoFocus,
  className,
}: {
  value: string;
  onChange: (text: string) => void;
  onSubmit?: () => void;
  enterSubmits?: boolean;
  onEscape?: () => void;
  label: string;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
}) {
  const ws = useWorkspace();
  // Cards are seen by everyone, so anyone can be mentioned. Creating a task here would close the card, so it is not offered.
  const [live] = useState<MentionLive & { onSubmit?: () => void; enterSubmits?: boolean; onEscape?: () => void }>(() => ({
    ws,
    audience: "member",
    onSubmit,
    enterSubmits,
    onEscape,
  }));
  useEffect(() => {
    Object.assign(live, { ws, onSubmit, enterSubmits, onEscape });
  });
  const emitted = useRef(value);

  const editor = useEditor({
    immediatelyRender: false,
    autofocus: autoFocus ? "end" : false,
    content: toDoc(value),
    extensions: [
      StarterKit.configure({
        blockquote: false,
        bold: false,
        bulletList: false,
        code: false,
        codeBlock: false,
        heading: false,
        horizontalRule: false,
        italic: false,
        link: false,
        listItem: false,
        listKeymap: false,
        orderedList: false,
        strike: false,
        underline: false,
      }),
      Mention.configure({
        deleteTriggerWithBackspace: true,
        ...mentionOptions(live),
        suggestion: {
          ...mentionOptions(live).suggestion,
          command: ({ editor, range, props }) => {
            const item = props as unknown as MentionItem;
            if (item.kind !== "create") editor.chain().focus().insertContentAt(range, mentionContent(item.kind, item.id, item.label)).run();
          },
        },
      }),
      Placeholder.configure({ placeholder: placeholder ?? "" }),
      // Lower priority than the @ menu, so Enter picks a person while the menu is open.
      Extension.create({
        name: "keys",
        addKeyboardShortcuts: () => ({
          Enter: () => (live.enterSubmits ? run(live.onSubmit) : false),
          "Mod-Enter": () => run(live.onSubmit),
          // ProseMirror swallows Escape, so with nothing else to do it closes the card it sits in.
          Escape: ({ editor }) => run(live.onEscape ?? (() => editor.view.dom.closest("dialog")?.requestClose())),
        }),
      }),
    ],
    editorProps: { attributes: { "aria-label": label, role: "textbox", "aria-multiline": "true", class: "outline-none whitespace-pre-wrap" } },
    onUpdate: ({ editor }) => {
      emitted.current = editor.getText({ blockSeparator: "\n", textSerializers: { mention: ({ node }) => token(node.attrs), hardBreak: () => "\n" } });
      onChange(emitted.current);
    },
  });

  // Cleared or replaced from outside, such as after a comment is posted.
  useEffect(() => {
    if (!editor || value === emitted.current) return;
    emitted.current = value;
    editor.commands.setContent(toDoc(value), { emitUpdate: false });
  }, [editor, value]);

  return (
    <EditorContent
      editor={editor}
      className={cn(
        "min-h-16 rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/20",
        className,
      )}
    />
  );
}

/** Plain text with its mentions drawn as chips. A task chip opens the task. */
export function MentionText({ text, className }: { text: string; className?: string }) {
  const ws = useWorkspace();
  const { openTask } = useTaskDialog();
  return (
    <span className={cn("whitespace-pre-wrap", className)}>
      {splitMentions(text).map((p, i) => {
        if ("text" in p) return p.text;
        const tone = mentionTone(p.id, ws.lookup);
        const task = p.id.startsWith("task:");
        return (
          <span
            key={i}
            className="mention"
            data-id={p.id}
            style={{ ["--tone" as string]: `var(--sub-${tone})` }}
            onClick={
              task
                ? (e) => {
                    e.stopPropagation();
                    openTask(p.id.slice(5));
                  }
                : undefined
            }
          >
            {task ? p.label : `@${p.label}`}
          </span>
        );
      })}
    </span>
  );
}
