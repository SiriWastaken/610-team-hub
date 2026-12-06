/** Small Markdown typing helpers for the journal textarea. Each returns the new text and caret, or null to do nothing. */
export interface Edit {
  value: string;
  start: number;
  end: number;
}

const LIST = /^(\s*)([-*+] \[[ xX]\] |[-*+] |(\d+)[.)] )/;

/** Enter inside a list item starts the next item; Enter on an empty item ends the list. */
export function continueList(value: string, start: number, end: number): Edit | null {
  if (start !== end) return null;
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  const line = value.slice(lineStart, start);
  const m = LIST.exec(line);
  if (!m) return null;
  const lineEnd = value.indexOf("\n", start);
  const rest = value.slice(start, lineEnd === -1 ? value.length : lineEnd);
  if (line.length === m[0].length && !rest.trim()) return { value: value.slice(0, lineStart) + value.slice(start), start: lineStart, end: lineStart };
  const marker = m[3] ? m[2].replace(m[3], String(Number(m[3]) + 1)) : m[2].replace(/\[[xX]\]/, "[ ]");
  const insert = `\n${m[1]}${marker}`;
  const caret = start + insert.length;
  return { value: value.slice(0, start) + insert + value.slice(end), start: caret, end: caret };
}

/** Cmd+B / Cmd+I: wrap the selection in a marker, or unwrap it if already wrapped. */
export function toggleWrap(value: string, start: number, end: number, mark: string): Edit {
  const n = mark.length;
  if (value.slice(start - n, start) === mark && value.slice(end, end + n) === mark)
    return { value: value.slice(0, start - n) + value.slice(start, end) + value.slice(end + n), start: start - n, end: end - n };
  return { value: value.slice(0, start) + mark + value.slice(start, end) + mark + value.slice(end), start: start + n, end: end + n };
}
