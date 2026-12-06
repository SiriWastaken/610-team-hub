import type { AnyExtension } from "@tiptap/core";
import { Mention } from "@tiptap/extension-mention";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { StarterKit } from "@tiptap/starter-kit";

/**
 * What a journal entry can contain. Bodies are stored as Markdown; mentions are written as
 * `[@ id="user:<uid>" label="Name"]` or `[@ id="task:<id>" label="Title"]`.
 */
export const journalExtensions = (mention: Parameters<typeof Mention.configure>[0] = {}): AnyExtension[] => [
  StarterKit.configure({ link: { openOnClick: false, autolink: true } }),
  TaskList,
  TaskItem.configure({ nested: true }),
  Table,
  TableRow,
  TableHeader,
  TableCell,
  Mention.configure({ deleteTriggerWithBackspace: true, ...mention }),
];
