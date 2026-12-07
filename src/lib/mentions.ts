import type { Role, SubteamColor } from "./domain";

// Mentions are written as `[@ id="user:<uid>" label="Name"]` or `[@ id="task:<id>" label="Title"]`,
// in journal Markdown and in plain-text card descriptions and comments alike.

/** The people @mentioned in a text. */
export function mentionedUsers(text: string): string[] {
  return [...new Set([...text.matchAll(/\[@ [^\]]*?id="user:([^"]+)"/g)].map((m) => m[1]))];
}

/** A plain-text body cut into text and mentions, for showing it without an editor. */
export type Piece = { text: string } | { id: string; label: string };
export function splitMentions(text: string): Piece[] {
  const pieces: Piece[] = [];
  let last = 0;
  for (const m of text.matchAll(/\[@ id="([^"]+)" label="([^"]*)"\]/g)) {
    if (m.index > last) pieces.push({ text: text.slice(last, m.index) });
    pieces.push({ id: m[1], label: m[2] });
    last = m.index + m[0].length;
  }
  if (last < text.length) pieces.push({ text: text.slice(last) });
  return pieces;
}

/** Labels sit inside quotes and brackets, so those are swapped for look-alikes. */
export const mentionLabel = (label: string) => label.replace(/"/g, "”").replace(/\[/g, "(").replace(/\]/g, ")");

/** People are coloured by role. */
export const ROLE_TONE: Record<Role, SubteamColor> = { member: "green", executive: "blue", mentor: "violet" };

type Lookup = {
  user: (id: string) => { role: Role } | undefined;
  task: (id: string) => { subteamId: string } | undefined;
  subteam: (id: string) => { color: SubteamColor } | undefined;
};

/** The colour a mention is drawn in: people by role, tasks by their subteam. Read when drawing, never stored, since roles change. */
export function mentionTone(mentionId: string, look: Lookup): SubteamColor {
  const at = mentionId.indexOf(":");
  const kind = mentionId.slice(0, at);
  const id = mentionId.slice(at + 1);
  if (kind === "user") {
    const u = look.user(id);
    return u ? ROLE_TONE[u.role] : "slate";
  }
  const t = kind === "task" ? look.task(id) : undefined;
  return (t && look.subteam(t.subteamId)?.color) || "slate";
}
