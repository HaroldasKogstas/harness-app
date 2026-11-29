export type Same = { kind: 'same'; lines: string[] };

export type ConflictChunk = { kind: 'conflict'; ours: string[]; base: string[] | null; theirs: string[]; labels: { ours: string; base: string | null; theirs: string }; raw: string[] };

export type Chunk = Same | ConflictChunk;

export type Parsed = { chunks: Chunk[]; conflicts: ConflictChunk[]; eol: '\r\n' | '\n' };

export type Order = 'ours' | 'theirs' | 'ours-theirs' | 'theirs-ours';

export type Choice = { ours: readonly number[]; theirs: readonly number[]; theirsFirst: boolean } | { typed: string } | null;

const size = 7;

export function splitLines(text: string): string[] {
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

const bare = (line: string): string => line.replace(/\r?\n$/, '');

function markerOf(line: string): { char: '<' | '|' | '=' | '>'; label: string } | null {
  const text = bare(line);
  const char = text[0];
  if (char !== '<' && char !== '|' && char !== '=' && char !== '>') return null;
  if (!text.startsWith(char.repeat(size))) return null;
  if (char === '=') return text.length === size ? { char, label: '' } : null;
  if (text.length !== size && text[size] !== ' ') return null;
  return { char, label: text.slice(size + 1) };
}

function readConflict(lines: readonly string[], start: number): { chunk: ConflictChunk; end: number } | null {
  const open = markerOf(lines[start] ?? '');
  if (open?.char !== '<') return null;
  const ours: string[] = [];
  const theirs: string[] = [];
  let base: string[] | null = null;
  let baseLabel: string | null = null;
  let part: 'ours' | 'base' | 'theirs' = 'ours';
  let depth = 0;
  for (let at = start + 1; at < lines.length; at++) {
    const line = lines[at] as string;
    const mark = markerOf(line);
    const into = part === 'ours' ? ours : part === 'theirs' ? theirs : (base ?? []);
    if (mark === null) {
      into.push(line);
      continue;
    }
    if (mark.char === '<') {
      depth++;
      into.push(line);
    } else if (depth > 0) {
      if (mark.char === '>') depth--;
      into.push(line);
    } else if (mark.char === '|' && part === 'ours') {
      part = 'base';
      base = [];
      baseLabel = mark.label;
    } else if (mark.char === '=' && part !== 'theirs') {
      part = 'theirs';
    } else if (mark.char === '>' && part === 'theirs') {
      return { chunk: { kind: 'conflict', ours, base, theirs, labels: { ours: open.label, base: baseLabel, theirs: mark.label }, raw: lines.slice(start, at + 1) }, end: at + 1 };
    } else {
      return null;
    }
  }
  return null;
}

export type OpenEnds = { ours?: boolean; theirs?: boolean };

function openTheEnd(chunk: Chunk | undefined, open: OpenEnds): void {
  if (chunk?.kind !== 'conflict') return;
  const closed = chunk.raw.at(-1)?.endsWith('\n') === true;
  for (const side of ['ours', 'theirs'] as const) {
    const last = chunk[side].length - 1;
    if (last >= 0 && (open[side] === true || !closed)) chunk[side][last] = bare(chunk[side][last] as string);
  }
}

export function parseConflicts(text: string, open: OpenEnds = {}): Parsed {
  const lines = splitLines(text);
  const chunks: Chunk[] = [];
  const conflicts: ConflictChunk[] = [];
  let same: string[] = [];
  for (let at = 0; at < lines.length; ) {
    const found = markerOf(lines[at] as string)?.char === '<' ? readConflict(lines, at) : null;
    if (found === null) {
      same.push(lines[at] as string);
      at++;
      continue;
    }
    if (same.length > 0) chunks.push({ kind: 'same', lines: same });
    same = [];
    chunks.push(found.chunk);
    conflicts.push(found.chunk);
    at = found.end;
  }
  if (same.length > 0) chunks.push({ kind: 'same', lines: same });
  openTheEnd(chunks.at(-1), open);
  const first = lines.find((line) => line.endsWith('\n'));
  return { chunks, conflicts, eol: first?.endsWith('\r\n') === true ? '\r\n' : '\n' };
}

const allOf = (lines: readonly string[]): number[] => lines.map((_, index) => index);

export function choiceOf(conflict: ConflictChunk, order: Order): Choice {
  const ours = order === 'theirs' ? [] : allOf(conflict.ours);
  const theirs = order === 'ours' ? [] : allOf(conflict.theirs);
  return { ours, theirs, theirsFirst: order === 'theirs-ours' };
}

export function typedLines(typed: string, eol: string): string[] {
  return splitLines(typed.replace(/\r?\n/g, eol));
}

export const joinLines = (lines: readonly string[], eol: string): string => lines.map((line, at) => (at < lines.length - 1 && !line.endsWith('\n') ? `${line}${eol}` : line)).join('');

export function keepEnds(original: string, typed: string, eol: string): string {
  const before = splitLines(original);
  const after = splitLines(typed);
  const same = (a: string | undefined, b: string | undefined): boolean => a !== undefined && b !== undefined && bare(a) === bare(b);
  let head = 0;
  while (head < after.length && same(before[head], after[head])) head++;
  let tail = 0;
  while (tail < after.length - head && tail < before.length - head && same(before[before.length - 1 - tail], after[after.length - 1 - tail])) tail++;
  return after
    .map((line, at) => {
      if (!line.endsWith('\n')) return line;
      const from = at < head ? before[at] : at >= after.length - tail ? before[before.length - after.length + at] : undefined;
      const end = from === undefined ? eol : (/\r?\n$/.exec(from)?.[0] ?? eol);
      return `${bare(line)}${end}`;
    })
    .join('');
}

export function linesOf(conflict: ConflictChunk, choice: Choice, eol: string): string[] | null {
  if (choice === null) return null;
  if ('typed' in choice) return typedLines(choice.typed, eol);
  const pick = (lines: readonly string[], chosen: readonly number[]): string[] => lines.filter((_, index) => chosen.includes(index));
  const ours = pick(conflict.ours, choice.ours);
  const theirs = pick(conflict.theirs, choice.theirs);
  return choice.theirsFirst ? [...theirs, ...ours] : [...ours, ...theirs];
}

export function buildResult(parsed: Parsed, choices: readonly Choice[], eol: string = parsed.eol): string {
  const out: string[] = [];
  let index = 0;
  for (const chunk of parsed.chunks) {
    if (chunk.kind === 'same') out.push(...chunk.lines);
    else out.push(...(linesOf(chunk, choices[index++] ?? null, eol) ?? chunk.raw));
  }
  return joinLines(out, eol);
}

export const hasConflicts = (text: string): boolean => parseConflicts(text).conflicts.length > 0;
