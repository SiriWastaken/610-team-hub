/** The people @mentioned in a journal body, as written by the editor: `[@ id="user:<uid>" ...]`. */
export function mentionedUsers(markdown: string): string[] {
  return [...new Set([...markdown.matchAll(/\[@ [^\]]*?id="user:([^"]+)"/g)].map((m) => m[1]))];
}
