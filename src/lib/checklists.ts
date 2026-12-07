import type { Checklist } from "./domain";
import type { ChecklistOp } from "./validation";

export const CHECKLIST_LIMITS = { lists: 10, items: 100 } as const;

/**
 * One change to a card's checklists. The server applies it inside a transaction, so two people ticking
 * different items never undo each other; the card applies the same change at once while it saves.
 * Returns the lists unchanged when the target is gone (someone else deleted it).
 */
export function applyChecklistOp(lists: Checklist[], op: ChecklistOp): Checklist[] {
  const inList = (id: string, f: (l: Checklist) => Checklist) => lists.map((l) => (l.id === id ? f(l) : l));
  switch (op.op) {
    case "addList":
      if (lists.length >= CHECKLIST_LIMITS.lists || lists.some((l) => l.id === op.listId)) return lists;
      return [...lists, { id: op.listId, title: op.title, items: [] }];
    case "renameList":
      return inList(op.listId, (l) => ({ ...l, title: op.title }));
    case "deleteList":
      return lists.filter((l) => l.id !== op.listId);
    case "addItem":
      return inList(op.listId, (l) =>
        l.items.length >= CHECKLIST_LIMITS.items || l.items.some((i) => i.id === op.itemId)
          ? l
          : { ...l, items: [...l.items, { id: op.itemId, text: op.text, done: false }] },
      );
    case "editItem":
      return inList(op.listId, (l) => ({ ...l, items: l.items.map((i) => (i.id === op.itemId ? { ...i, text: op.text } : i)) }));
    case "toggleItem":
      return inList(op.listId, (l) => ({ ...l, items: l.items.map((i) => (i.id === op.itemId ? { ...i, done: op.done } : i)) }));
    case "deleteItem":
      return inList(op.listId, (l) => ({ ...l, items: l.items.filter((i) => i.id !== op.itemId) }));
  }
}

/** Ticked and total items across every checklist, for the badge on the card. */
export function checklistProgress(lists: Checklist[]): { done: number; total: number } {
  const items = lists.flatMap((l) => l.items);
  return { done: items.filter((i) => i.done).length, total: items.length };
}
