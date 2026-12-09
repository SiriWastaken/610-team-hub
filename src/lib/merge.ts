/**
 * Three-way merge of plain text by lines, for two people editing the same journal entry.
 * Never loses text. Where both changed the same lines, edits to different spots in the text are both kept
 * (two people typing in one paragraph); edits to the same spot keep their lines first, then mine.
 */
export function mergeText(base: string, mine: string, theirs: string): string {
  if (mine === theirs || theirs === base) return mine;
  if (mine === base) return theirs;
  const [b, m, t] = [base, mine, theirs].map((s) => s.split("\n"));
  const toMine = matches(b, m);
  const toTheirs = matches(b, t);
  const out: string[] = [];
  let [i, a, c] = [0, 0, 0];
  const flush = (bEnd: number, mEnd: number, tEnd: number) => {
    const [bb, mm, tt] = [b.slice(i, bEnd), m.slice(a, mEnd), t.slice(c, tEnd)];
    if (same(mm, bb)) out.push(...tt);
    else if (same(tt, bb) || same(mm, tt)) out.push(...mm);
    else {
      const both = bb.length && mm.length && tt.length ? sideBySide(bb.join("\n"), mm.join("\n"), tt.join("\n")) : null;
      out.push(...(both?.split("\n") ?? [...tt, ...mm]));
    }
  };
  for (let k = 0; k < b.length; k++) {
    const mk = toMine[k];
    const tk = toTheirs[k];
    if (mk === -1 || tk === -1) continue;
    flush(k, mk, tk);
    out.push(b[k]);
    [i, a, c] = [k + 1, mk + 1, tk + 1];
  }
  flush(b.length, m.length, t.length);
  return out.join("\n");
}

/** The part of `edit` that differs from `base`: where it starts and ends in `base`, and what replaced it. */
function changed(base: string, edit: string): [start: number, end: number, text: string] {
  let p = 0;
  while (p < base.length && p < edit.length && base[p] === edit[p]) p++;
  let s = 0;
  while (s < base.length - p && s < edit.length - p && base[base.length - 1 - s] === edit[edit.length - 1 - s]) s++;
  return [p, base.length - s, edit.slice(p, edit.length - s)];
}

/** Both edits applied to `base`, when they touch different spots in it; otherwise null. */
function sideBySide(base: string, mine: string, theirs: string): string | null {
  const [a, b] = [changed(base, mine), changed(base, theirs)];
  const [first, second] = a[0] <= b[0] ? [a, b] : [b, a];
  if (first[1] >= second[0]) return null;
  return base.slice(0, first[0]) + first[2] + base.slice(first[1], second[0]) + second[2] + base.slice(second[1]);
}

/** Title and date: whoever changed it wins; if both did, mine. */
export function mergeField<T>(base: T, mine: T, theirs: T): T {
  return mine === base ? theirs : mine;
}

const same = (x: string[], y: string[]) => x.length === y.length && x.every((v, i) => v === y[i]);

/** For each line of `a`, the index of the matching line in `b` along a longest common subsequence, or -1. */
function matches(a: string[], b: string[]): number[] {
  const result = new Array<number>(a.length).fill(-1);
  // Matching prefix and suffix first keeps the table small for typical edits.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) result[start] = start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) result[--endA] = --endB;
  const n = endA - start;
  const w = endB - start;
  // ponytail: O(n*w) table; fine for journal entries (a few thousand lines at most).
  const len = Array.from({ length: n + 1 }, () => new Uint32Array(w + 1));
  for (let x = n - 1; x >= 0; x--)
    for (let y = w - 1; y >= 0; y--)
      len[x][y] = a[start + x] === b[start + y] ? len[x + 1][y + 1] + 1 : Math.max(len[x + 1][y], len[x][y + 1]);
  for (let x = 0, y = 0; x < n && y < w; ) {
    if (a[start + x] === b[start + y]) result[start + x++] = start + y++;
    else if (len[x + 1][y] >= len[x][y + 1]) x++;
    else y++;
  }
  return result;
}

/** Where a caret at `pos` in `before` belongs in `after`, assuming the edit happened elsewhere. */
export function shiftCaret(before: string, after: string, pos: number): number {
  let p = 0;
  while (p < before.length && p < after.length && before[p] === after[p]) p++;
  if (pos <= p) return pos;
  let s = 0;
  while (s < before.length - p && s < after.length - p && before[before.length - 1 - s] === after[after.length - 1 - s]) s++;
  return pos >= before.length - s ? pos + after.length - before.length : Math.min(pos, after.length);
}
