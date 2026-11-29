import type { DiffFile, DiffLine } from '@harness/extension-api';

export type Pair = { left: number | null; right: number | null };

export type Range = readonly [start: number, end: number];

export function flatLines(file: DiffFile): DiffLine[] {
  return file.hunks.flatMap((hunk, index) => {
    let old = hunk.oldStart;
    let now = hunk.newStart;
    return hunk.lines.map((text): DiffLine => {
      const kind = text[0] === '+' || text[0] === '-' ? text[0] : ' ';
      const line = { kind, text: text.slice(1), old: kind === '+' ? null : old, now: kind === '-' ? null : now, hunk: index } as const;
      if (kind !== '+') old++;
      if (kind !== '-') now++;
      return line;
    });
  });
}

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

export function wordMarks(before: string, after: string): { before: Range[]; after: Range[] } | null {
  const a = tokensOf(before);
  const b = tokensOf(after);
  if (a.length * b.length > maxCells) return null;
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

function rangesOf(tokens: readonly string[], same: readonly boolean[]): Range[] {
  const ranges: Array<[number, number]> = [];
  let at = 0;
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
