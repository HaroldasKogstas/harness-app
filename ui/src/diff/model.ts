import { linesOfHunks, type DiffFile, type DiffLine } from '@harness/extension-api';

export type Pair = { left: number | null; right: number | null };

export type Range = readonly [start: number, end: number];

export const flatLines = (file: DiffFile): DiffLine[] => linesOfHunks(file.hunks);

export const startsChange = (lines: readonly DiffLine[], index: number): boolean => {
  const line = lines[index];
  const before = lines[index - 1];
  return line !== undefined && line.kind !== ' ' && (before === undefined || before.hunk !== line.hunk || before.kind === ' ');
};

export function sideBySide(lines: readonly DiffLine[]): Pair[] {
  const pairs: Pair[] = [];
  let removed: number[] = [];
  let added: number[] = [];
  const flush = (): void => {
    for (let at = 0; at < Math.max(removed.length, added.length); at++) pairs.push({ left: removed[at] ?? null, right: added[at] ?? null });
    removed = [];
    added = [];
  };
  lines.forEach((line, index) => {
    if (lines[index - 1]?.hunk !== line.hunk) flush();
    if (line.kind === '-') {
      if (added.length > 0) flush();
      removed.push(index);
    } else if (line.kind === '+') added.push(index);
    else {
      flush();
      pairs.push({ left: index, right: index });
    }
  });
  flush();
  return pairs;
}

export function partners(pairs: readonly Pair[]): Map<number, number> {
  const found = new Map<number, number>();
  for (const { left, right } of pairs) {
    if (left === null || right === null || left === right) continue;
    found.set(left, right);
    found.set(right, left);
  }
  return found;
}

const tokensOf = (text: string): string[] => text.match(/\w+|\s+|[^\w\s]/gu) ?? [];

const maxCells = 250_000;
const maxEdits = 400;
const maxCompared = 5_000_000;
const wordLimit = 100;

export const longLine = 10_000;
const shownBefore = 30;
const shownAfter = 300;
export const shownMost = 4000;

export type Marks = { before: Range[]; after: Range[] };

export function wordMarks(before: string, after: string): Marks | null {
  if (before.length > longLine || after.length > longLine) return longMarks(before, after);
  const a = tokensOf(before);
  const b = tokensOf(after);
  if (a.length * b.length > maxCells) return longMarks(before, after);
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] = a[i] === b[j] ? (table[(i + 1) * width + j + 1] as number) + 1 : Math.max(table[(i + 1) * width + j] as number, table[i * width + j + 1] as number);
    }
  }
  const sameA = new Array<boolean>(a.length).fill(false);
  const sameB = new Array<boolean>(b.length).fill(false);
  let same = 0;
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) {
      sameA[i] = true;
      sameB[j] = true;
      if ((a[i] as string).trim() !== '') same += (a[i] as string).length;
      i++;
      j++;
    } else if ((table[(i + 1) * width + j] as number) >= (table[i * width + j + 1] as number)) i++;
    else j++;
  }
  const longest = Math.max(before.replace(/\s/gu, '').length, after.replace(/\s/gu, '').length);
  if (longest > 0 && same / longest < 0.25) return null;
  return { before: rangesOf(a, sameA), after: rangesOf(b, sameB) };
}

export function changedPart(before: string, after: string): { head: number; tail: number } {
  const least = Math.min(before.length, after.length);
  let head = 0;
  while (head < least && before.charCodeAt(head) === after.charCodeAt(head)) head++;
  let tail = 0;
  while (tail < least - head && before.charCodeAt(before.length - 1 - tail) === after.charCodeAt(after.length - 1 - tail)) tail++;
  const inWord = (at: number): boolean => /\w/.test(before[at] ?? '');
  for (let step = 0; step < wordLimit && head > 0 && inWord(head - 1); step++) head--;
  for (let step = 0; step < wordLimit && tail > 0 && inWord(before.length - tail); step++) tail--;
  return { head, tail };
}

function longMarks(before: string, after: string): Marks | null {
  const { head, tail } = changedPart(before, after);
  const inner = [before.slice(head, before.length - tail), after.slice(head, after.length - tail)] as const;
  if (inner[0].length + inner[1].length > maxCompared) return null;
  const a = tokensOf(inner[0]);
  const b = tokensOf(inner[1]);
  const same = fewEdits(a, b);
  if (same === null) return null;
  const kept = head + tail + a.reduce((sum, token, at) => sum + (same.a[at] === true ? token.length : 0), 0);
  if (kept / Math.max(before.length, after.length) < 0.25) return null;
  return { before: rangesOf(a, same.a, head), after: rangesOf(b, same.b, head) };
}

function fewEdits(a: readonly string[], b: readonly string[]): { a: boolean[]; b: boolean[] } | null {
  const most = Math.min(maxEdits, a.length + b.length);
  const middle = most + 1;
  const ends = new Int32Array(2 * most + 3).fill(-1);
  const steps: Int32Array[] = [];
  const reach = (from: Int32Array, k: number): { x: number; down: boolean } | null => {
    const below = from[middle + k + 1] ?? -1;
    const right = from[middle + k - 1] ?? -1;
    const down = below >= 0 && below - k <= b.length ? below : -1;
    const across = right >= 0 && right < a.length ? right + 1 : -1;
    return down < 0 && across < 0 ? null : down >= across ? { x: down, down: true } : { x: across, down: false };
  };
  for (let count = 0; count <= most; count++) {
    steps.push(ends.slice());
    for (let k = -count; k <= count; k += 2) {
      let x = count === 0 ? 0 : (reach(steps[count] as Int32Array, k)?.x ?? -1);
      if (x >= 0) while (x < a.length && x - k < b.length && a[x] === b[x - k]) x++;
      ends[middle + k] = x;
      if (k !== a.length - b.length || x < a.length) continue;
      const same = { a: new Array<boolean>(a.length).fill(true), b: new Array<boolean>(b.length).fill(true) };
      for (let at = count, line = k; at > 0; at--) {
        const step = reach(steps[at] as Int32Array, line);
        if (step === null) break;
        if (step.down) same.b[step.x - line - 1] = false;
        else same.a[step.x - 1] = false;
        line += step.down ? 1 : -1;
      }
      return same;
    }
  }
  return null;
}

export function piecesOf(length: number, places: readonly Range[]): Range[] {
  if (places.length === 0) return [[0, Math.min(length, shownMost)]];
  const pieces: Array<[number, number]> = [];
  let left = shownMost;
  for (const [start, end] of places) {
    const last = pieces.at(-1);
    const from = Math.max(last?.[1] ?? 0, start - shownBefore);
    const to = Math.min(length, end + shownAfter, from + left);
    if (to <= from) continue;
    if (last !== undefined && last[1] === from) last[1] = to;
    else pieces.push([from, to]);
    left -= to - from;
    if (left <= 0) break;
  }
  return pieces;
}

function rangesOf(tokens: readonly string[], same: readonly boolean[], from = 0): Range[] {
  const ranges: Array<[number, number]> = [];
  let at = from;
  tokens.forEach((token, index) => {
    const end = at + token.length;
    if (!same[index]) {
      const last = ranges.at(-1);
      const gap = tokens[index - 1] ?? '';
      if (last !== undefined && (last[1] === at || (gap.trim() === '' && last[1] === at - gap.length))) last[1] = end;
      else ranges.push([at, end]);
    }
    at = end;
  });
  return ranges;
}

export type Span = { start: number; end: number };

function hashOf(text: string, from = 2166136261): number {
  let hash = Math.imul(from, 16777619) + 1;
  for (let at = 0; at < text.length; at++) hash = Math.imul(hash ^ text.charCodeAt(at), 16777619);
  return hash >>> 0;
}

export function rowKeys(rows: ReadonlyArray<{ left: number | null; right: number | null } | null>, lines: readonly DiffLine[]): string[] {
  const times = new Map<string, number>();
  for (const line of lines) if (line.old === null) times.set(line.text, (times.get(line.text) ?? 0) + 1);
  let old = 0;
  let last = 0;
  const names = lines.map((line) => {
    if (line.old === null) {
      last = hashOf(line.text, times.get(line.text) === 1 ? undefined : last);
      return `${old}+${last}`;
    }
    old = line.old;
    last = old;
    return `${old}`;
  });
  const taken = new Set<string>();
  return rows.map((row, at) => {
    const place = row ?? rows[at + 1];
    const name = `${row === null ? 'hunk ' : ''}${names[place?.left ?? place?.right ?? -1]}`;
    const key = taken.has(name) ? `${name} ${at}` : name;
    taken.add(key);
    return key;
  });
}

export function floatTop(span: { top: number; bottom: number }, view: { top: number; bottom: number }, height: number, gap = 4): number | null {
  if (span.bottom <= view.top || span.top >= view.bottom) return null;
  let top = Math.min(Math.max(span.top, view.top + gap), span.bottom - height);
  top = Math.min(Math.max(top, span.top), view.bottom - gap - height);
  return Math.max(top, view.top + gap);
}

export function linesOfRows(rows: ReadonlyArray<{ left: number | null; right: number | null } | null>, lines: readonly DiffLine[], span: Span): number[] {
  const found = new Set<number>();
  for (let at = span.start; at < span.end; at++) {
    const row = rows[at];
    if (row == null) continue;
    for (const index of [row.left, row.right]) if (index !== null && lines[index] !== undefined && lines[index].kind !== ' ') found.add(index);
  }
  return [...found].sort((a, b) => a - b);
}

export function rowsOfLines(rows: ReadonlyArray<{ left: number | null; right: number | null } | null>, picked: ReadonlySet<number>): Span | null {
  let start = -1;
  let end = -1;
  rows.forEach((row, at) => {
    if (row === null || !((row.left !== null && picked.has(row.left)) || (row.right !== null && picked.has(row.right)))) return;
    if (start === -1) start = at;
    end = at + 1;
  });
  return start === -1 ? null : { start, end };
}
