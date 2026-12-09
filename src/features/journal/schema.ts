import type { AnyExtension } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import { Mention } from "@tiptap/extension-mention";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { StarterKit } from "@tiptap/starter-kit";

/**
 * What a journal entry can contain. Bodies are stored as Markdown; mentions are written as
 * `[@ id="user:<uid>" label="Name"]` or `[@ id="task:<id>" label="Title"]`.
 */
export const journalExtensions = (
  mention: Parameters<typeof Mention.configure>[0] = {},
  /** Live editing brings its own undo and redo, which only undo your own changes. */
  { sharedHistory = false } = {},
): AnyExtension[] => [
  StarterKit.configure({ link: { openOnClick: false, autolink: true }, ...(sharedHistory && { undoRedo: false }) }),
  TaskList,
  TaskItem.configure({ nested: true }),
  Table,
  TableRow,
  TableHeader,
  TableCell,
  Mention.configure({ deleteTriggerWithBackspace: true, ...mention }),
];

let manager: MarkdownManager | null = null;
/**
 * Markdown as the editor writes it. The client compares against this so opening an entry is not an edit,
 * and the server merges against it so old entries written another way (`* item`) do not look changed.
 */
export function normalizeMarkdown(md: string): string {
  if (!md.trim()) return "";
  manager ??= new MarkdownManager({ extensions: journalExtensions() });
  return manager.serialize(manager.parse(md)).trimEnd(); // an empty last paragraph is not text
}
