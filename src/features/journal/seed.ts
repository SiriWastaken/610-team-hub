import "server-only";
import { getSchema } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import { prosemirrorJSONToYDoc } from "@tiptap/y-tiptap";
import * as Y from "yjs";
import { journalExtensions } from "./schema";

/** The field of the shared document the editor reads and writes. */
export const FRAGMENT = "default";

/** Older Markdown wrote empty lines and list items as `&nbsp;`; they come back as empty ones, not as that text. */
function withoutNbsp<T extends { content?: unknown[]; text?: string }>(node: T): T {
  const content = (node.content as T[] | undefined)?.filter((c) => c.text?.trim() !== "&nbsp;").map(withoutNbsp);
  return content ? { ...node, content } : node;
}

/** An entry written before live editing existed, as a first shared-document update. */
export function markdownToUpdate(markdown: string): Uint8Array {
  const extensions = journalExtensions();
  const json = withoutNbsp(new MarkdownManager({ extensions }).parse(markdown));
  return Y.encodeStateAsUpdate(prosemirrorJSONToYDoc(getSchema(extensions), json, FRAGMENT));
}
