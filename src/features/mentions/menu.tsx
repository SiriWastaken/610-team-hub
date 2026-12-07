"use client";

import { computePosition, flip, offset, shift } from "@floating-ui/dom";
import { ReactRenderer } from "@tiptap/react";
import type { SuggestionKeyDownProps, SuggestionOptions, SuggestionProps } from "@tiptap/suggestion";
import { Plus } from "lucide-react";
import { useImperativeHandle, useState, type Ref } from "react";
import { cn } from "@/components/ui/cn";
import { Avatar, StatusIcon } from "@/components/ui/icons";
import type { TaskStatus } from "@/lib/domain";

/** One row in the @ menu: a person, a task, or "create this task". */
export type MentionItem =
  | { kind: "user"; id: string; label: string; photoURL: string | null }
  | { kind: "task"; id: string; label: string; status: TaskStatus }
  | { kind: "create"; id: string; label: string };

type ListHandle = { onKeyDown: (e: KeyboardEvent) => boolean };
type ListProps = { items: MentionItem[]; command: (item: MentionItem) => void; ref?: Ref<ListHandle> };

function MentionList({ items, command, ref }: ListProps) {
  const [active, setActive] = useState(0);
  const [shownFor, setShownFor] = useState(items);
  if (shownFor !== items) {
    setShownFor(items);
    setActive(0);
  }
  useImperativeHandle(ref, () => ({
    onKeyDown: (e) => {
      if (e.key === "ArrowDown") setActive((a) => (a + 1) % Math.max(items.length, 1));
      else if (e.key === "ArrowUp") setActive((a) => (a - 1 + items.length) % Math.max(items.length, 1));
      else if ((e.key === "Enter" || e.key === "Tab") && items[active]) command(items[active]);
      else return false;
      return true;
    },
  }));
  if (items.length === 0) return null;
  return (
    <ul role="listbox" aria-label="Mention" className="w-72 rounded-lg border border-line bg-surface p-1 text-sm shadow-pop">
      {items.map((item, i) => (
        <li key={`${item.kind}-${item.id}`} role="option" aria-selected={i === active}>
          <button
            type="button"
            onMouseEnter={() => setActive(i)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => command(item)}
            className={cn("flex h-8 w-full items-center gap-2 rounded-md px-2 text-left", i === active && "bg-hover")}
          >
            {item.kind === "user" && <Avatar name={item.label} photoURL={item.photoURL} size={18} />}
            {item.kind === "task" && <StatusIcon status={item.status} />}
            {item.kind === "create" && <Plus className="size-3.5 text-fg-3" />}
            <span className="min-w-0 flex-1 truncate">{item.kind === "create" ? `Create task "${item.label}"` : item.label}</span>
            <span className="shrink-0 text-xs text-fg-3">{item.kind === "user" ? "Person" : item.kind === "task" ? "Task" : ""}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Draws the @ menu next to the caret, in a layer above the page. */
export const renderMentionMenu: SuggestionOptions<MentionItem>["render"] = () => {
  let view: ReactRenderer<ListHandle, ListProps> | null = null;
  const place = (props: SuggestionProps<MentionItem>) => {
    const rect = props.clientRect?.();
    const el = view?.element as HTMLElement | undefined;
    if (!rect || !el) return;
    const anchor = { getBoundingClientRect: () => rect };
    computePosition(anchor, el, { placement: "bottom-start", strategy: "fixed", middleware: [offset(6), flip(), shift({ padding: 8 })] }).then(
      ({ x, y }) => Object.assign(el.style, { left: `${x}px`, top: `${y}px` }),
    );
  };
  return {
    onStart: (props) => {
      view = new ReactRenderer(MentionList, { props, editor: props.editor });
      const el = view.element as HTMLElement;
      Object.assign(el.style, { position: "fixed", zIndex: "60", left: "0", top: "0" });
      // Inside an open <dialog> only its top layer is interactive, so join it when there is one.
      (props.editor.view.dom.closest("dialog") ?? document.body).append(el);
      place(props);
    },
    onUpdate: (props) => {
      view?.updateProps(props);
      place(props);
    },
    onKeyDown: ({ event }: SuggestionKeyDownProps) => {
      if (event.key === "Escape") {
        view?.destroy();
        view?.element.remove();
        view = null;
        return true;
      }
      return view?.ref?.onKeyDown(event) ?? false;
    },
    onExit: () => {
      view?.destroy();
      view?.element.remove();
      view = null;
    },
  };
};
