import type { DiffHunk } from '@harness/protocol/diffs';

type Op = { kind: ' ' | '-' | '+'; text: string };

const context = 3;
const maxEdits = 4000;

export const splitLines = (text: string): string[] => (text === '' ? [] : text.replace(/\r?\n$/, '').split(/\r?\n/));

function middleOps(a: readonly string[], b: readonly string[]): Op[] {
  const n = a.length;
  const m = b.length;
  const replace = (): Op[] => [...a.map((text): Op => ({ kind: '-', text })), ...b.map((text): Op => ({ kind: '+', text }))];
  if (n === 0 || m === 0) return replace();
  const max = n + m;
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = false;
  const steps = Math.min(max, maxEdits);
  for (let d = 0; d <= steps && !found; d++) {
    trace.push(v.slice(offset - d, offset + d + 1));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && (v[offset + k - 1] as number) < (v[offset + k + 1] as number)) ? (v[offset + k + 1] as number) : (v[offset + k - 1] as number) + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        found = true;
        break;
      }
    }
  }
  if (!found) return replace();
  const ops: Op[] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d > 0; d--) {
    const before = trace[d] as Int32Array;
    const k = x - y;
    const down = k === -d || (k !== d && (before[d + k - 1] as number) < (before[d + k + 1] as number));
    const prevK = down ? k + 1 : k - 1;
    const prevX = before[d + prevK] as number;
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      y--;
      ops.push({ kind: ' ', text: a[--x] as string });
    }
    if (down) ops.push({ kind: '+', text: b[--y] as string });
    else ops.push({ kind: '-', text: a[--x] as string });
  }
  while (x > 0 && y > 0) {
    y--;
    ops.push({ kind: ' ', text: a[--x] as string });
  }
  return ops.reverse();
}

function opsOf(a: readonly string[], b: readonly string[]): Op[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const same = (text: string): Op => ({ kind: ' ', text });
  return [...a.slice(0, start).map(same), ...middleOps(a.slice(start, a.length - end), b.slice(start, b.length - end)), ...a.slice(a.length - end).map(same)];
}

export function diffHunks(before: string, after: string): DiffHunk[] {
  const ops = opsOf(splitLines(before), splitLines(after));
  const hunks: DiffHunk[] = [];
  let oldLine = 1;
  let newLine = 1;
  let hunk: DiffHunk | null = null;
  let keep: number | null = null;
  ops.forEach((op, index) => {
    if (op.kind === ' ') {
      if (hunk !== null) {
        if (keep === null) {
          let run = 0;
          while (ops[index + run]?.kind === ' ') run++;
          keep = index + run < ops.length && run <= 2 * context ? run : context;
        }
        if (keep > 0) {
          hunk.lines.push(` ${op.text}`);
          hunk.oldLines++;
          hunk.newLines++;
          keep--;
        } else {
          hunk = null;
        }
      }
      oldLine++;
      newLine++;
      return;
    }
    if (hunk === null) {
      const lead = ops.slice(Math.max(0, index - context), index).filter((item) => item.kind === ' ');
      hunk = { oldStart: oldLine - lead.length, oldLines: lead.length, newStart: newLine - lead.length, newLines: lead.length, lines: lead.map((item) => ` ${item.text}`) };
      hunks.push(hunk);
    }
    keep = null;
    hunk.lines.push(`${op.kind}${op.text}`);
    if (op.kind === '-') {
      hunk.oldLines++;
      oldLine++;
    } else {
      hunk.newLines++;
      newLine++;
    }
  });
  return hunks;
}

export function applyHunks(text: string, hunks: readonly DiffHunk[], reverse = false): string | null {
  const crlf = text.includes('\r\n');
  const lines = text.split(/\r?\n/);
  let shift = 0;
  for (const hunk of hunks) {
    const body = hunk.lines.filter((line) => !line.startsWith('\\'));
    const from = body.filter((line) => !line.startsWith(reverse ? '-' : '+')).map((line) => line.slice(1));
    const to = body.filter((line) => !line.startsWith(reverse ? '+' : '-')).map((line) => line.slice(1));
    const at = Math.max(0, (reverse ? hunk.newStart : hunk.oldStart) - 1 + shift);
    if (from.some((line, index) => lines[at + index] !== line)) return null;
    lines.splice(at, from.length, ...to);
    shift += to.length - from.length;
  }
  return lines.join(crlf ? '\r\n' : '\n');
}

export function lineCounts(hunks: readonly DiffHunk[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const hunk of hunks)
    for (const line of hunk.lines) {
      if (line.startsWith('+')) added++;
      else if (line.startsWith('-')) removed++;
    }
  return { added, removed };
}
