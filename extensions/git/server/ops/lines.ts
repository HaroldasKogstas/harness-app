import fs from 'node:fs';
import path from 'node:path';
import type { z } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import type { GitPart, PatchLine } from '../../shared.ts';

export type LinesPart = GitPart<never, 'applyLines' | 'linesPatch'>;

type Kind = ' ' | '+' | '-';

export type RawLine = { kind: Kind; text: string; eol: boolean; old: number | null; now: number | null };

export type RawHunk = { oldStart: number; oldLines: number; newStart: number; newLines: number; lines: RawLine[] };

export type RawFile = { created: string | null; deleted: string | null; hunks: RawHunk[] };

export type Wanted = z.infer<typeof PatchLine>;

type Marked = { kind: Kind; text: string; eol: boolean; on: boolean };

const fileCut = 4 * 1024 * 1024;

const notText = '\ufffd';

const kindOf = (mark: string | undefined): Kind => (mark === '+' || mark === '-' ? mark : ' ');

export function parseFileDiff(output: string): RawFile | null {
  const sections = output.split(/^(?=diff --git )/m).filter((part) => part.startsWith('diff --git '));
  const section = sections.find((part) => !/^deleted file mode /m.test(part.split('\n@@')[0] ?? '')) ?? sections[0];
  if (section === undefined) return null;
  const file: RawFile = { created: null, deleted: null, hunks: [] };
  let hunk: RawHunk | null = null;
  let oldLeft = 0;
  let newLeft = 0;
  let old = 0;
  let now = 0;
  let last: RawLine | null = null;
  for (const line of section.split('\n')) {
    if (line.startsWith('\\')) {
      if (last !== null) last.eol = false;
      continue;
    }
    if (hunk !== null && (oldLeft > 0 || newLeft > 0)) {
      const kind = kindOf(line[0]);
      last = { kind, text: line.slice(1), eol: true, old: kind === '+' ? null : old, now: kind === '-' ? null : now };
      hunk.lines.push(last);
      if (kind !== '+') {
        old++;
        oldLeft--;
      }
      if (kind !== '-') {
        now++;
        newLeft--;
      }
      continue;
    }
    const head = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (head !== null) {
      hunk = { oldStart: Number(head[1]), oldLines: Number(head[2] ?? 1), newStart: Number(head[3]), newLines: Number(head[4] ?? 1), lines: [] };
      file.hunks.push(hunk);
      oldLeft = hunk.oldLines;
      newLeft = hunk.newLines;
      old = hunk.oldStart;
      now = hunk.newStart;
      last = null;
      continue;
    }
    if (hunk !== null) continue;
    const created = /^new file mode (\d+)/.exec(line);
    const deleted = /^deleted file mode (\d+)/.exec(line);
    if (created !== null) file.created = created[1] as string;
    if (deleted !== null) file.deleted = deleted[1] as string;
  }
  return file;
}

export function newFileDiff(text: string): RawFile {
  const parts = text.split('\n');
  const ended = parts.at(-1) === '';
  if (ended) parts.pop();
  const lines = parts.map((part, index): RawLine => ({ kind: '+', text: part, eol: ended || index < parts.length - 1, old: null, now: index + 1 }));
  return { created: '100644', deleted: null, hunks: lines.length === 0 ? [] : [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: lines.length, lines }] };
}

const plain = (text: string): string => text.replace(/\r$/, '');

export function findLines(file: RawFile, wanted: readonly Wanted[]): Set<RawLine> | null {
  const found = new Set<RawLine>();
  const changes = new Map<string, RawLine>();
  for (const line of file.hunks.flatMap((hunk) => hunk.lines)) if (line.kind !== ' ') changes.set(`${line.kind}${line.kind === '-' ? line.old : line.now}`, line);
  for (const want of wanted) {
    const kind = want.old !== null && want.now === null ? '-' : want.old === null && want.now !== null ? '+' : null;
    if (kind === null) continue;
    const line = changes.get(`${kind}${kind === '-' ? want.old : want.now}`);
    if (line === undefined || plain(line.text) !== want.text) return null;
    found.add(line);
  }
  return found.size === 0 ? null : found;
}

function quoted(name: string): string {
  if (!/[^\x20-\x7e]|["\\]/.test(name)) return name;
  const escapes: Record<number, string> = { 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r', 34: '\\"', 92: '\\\\' };
  let out = '';
  for (const byte of Buffer.from(name, 'utf8')) out += escapes[byte] ?? (byte < 32 || byte >= 127 ? `\\${byte.toString(8).padStart(3, '0')}` : String.fromCharCode(byte));
  return `"${out}"`;
}

const sideName = (prefix: 'a/' | 'b/', name: string): string => quoted(`${prefix}${name}`);

function inverted(file: RawFile, picked: ReadonlySet<RawLine>): { created: string | null; deleted: string | null; hunks: Array<{ oldStart: number; oldLines: number; lines: Marked[] }> } {
  return {
    created: file.deleted,
    deleted: file.created,
    hunks: file.hunks.map((hunk) => {
      const lines: Marked[] = [];
      let run: Marked[] = [];
      const flush = (): void => {
        lines.push(...run.filter((line) => line.kind === '-'), ...run.filter((line) => line.kind === '+'));
        run = [];
      };
      for (const line of hunk.lines) {
        const marked: Marked = { kind: line.kind === '+' ? '-' : line.kind === '-' ? '+' : ' ', text: line.text, eol: line.eol, on: picked.has(line) };
        if (marked.kind === ' ') {
          flush();
          lines.push(marked);
        } else run.push(marked);
      }
      flush();
      return { oldStart: hunk.newStart, oldLines: hunk.newLines, lines };
    }),
  };
}

function forward(file: RawFile, picked: ReadonlySet<RawLine>) {
  return { created: file.created, deleted: file.deleted, hunks: file.hunks.map((hunk) => ({ oldStart: hunk.oldStart, oldLines: hunk.oldLines, lines: hunk.lines.map((line): Marked => ({ kind: line.kind, text: line.text, eol: line.eol, on: picked.has(line) })) })) };
}

function chosen(lines: readonly Marked[]): Array<{ kind: Kind; text: string; eol: boolean }> {
  const out = lines.flatMap((line) => (line.kind === ' ' || line.on ? [{ kind: line.kind, text: line.text, eol: line.eol }] : line.kind === '-' ? [{ kind: ' ' as const, text: line.text, eol: line.eol }] : []));
  const fixed: Array<{ kind: Kind; text: string; eol: boolean }> = [];
  let later = false;
  for (let index = out.length - 1; index >= 0; index--) {
    const line = out[index] as (typeof out)[number];
    if (line.eol || !later || line.kind === '-') fixed.push(line);
    else if (line.kind === '+') fixed.push({ ...line, eol: true });
    else fixed.push({ kind: '+', text: line.text, eol: true }, { kind: '-', text: line.text, eol: false });
    if (line.kind !== '-') later = true;
  }
  return fixed.reverse();
}

export function buildPatch(file: RawFile, picked: ReadonlySet<RawLine>, reverse: boolean, name: string): string | null {
  const source = reverse ? inverted(file, picked) : forward(file, picked);
  const changes = source.hunks.flatMap((hunk) => hunk.lines).filter((line) => line.kind !== ' ');
  const missingBefore = source.created !== null;
  const missingAfter = source.deleted !== null && changes.every((line) => line.kind === '-' && line.on);
  const body: string[] = [];
  let delta = 0;
  for (const hunk of source.hunks) {
    if (!hunk.lines.some((line) => line.kind !== ' ' && line.on)) continue;
    const lines = chosen(hunk.lines);
    const oldCount = lines.filter((line) => line.kind !== '+').length;
    const newCount = lines.filter((line) => line.kind !== '-').length;
    let newStart = (hunk.oldLines === 0 ? hunk.oldStart + 1 : hunk.oldStart) + delta;
    if (newCount === 0) newStart -= 1;
    delta += newCount - oldCount;
    body.push(`@@ -${hunk.oldStart},${oldCount} +${newStart},${newCount} @@`);
    for (const line of lines) {
      body.push(`${line.kind}${line.text}`);
      if (!line.eol) body.push('\\ No newline at end of file');
    }
  }
  if (body.length === 0) return null;
  const head = [`diff --git ${sideName('a/', name)} ${sideName('b/', name)}`];
  if (missingBefore) head.push(`new file mode ${source.created}`);
  if (missingAfter) head.push(`deleted file mode ${source.deleted}`);
  head.push(`--- ${missingBefore ? '/dev/null' : sideName('a/', name)}`, `+++ ${missingAfter ? '/dev/null' : sideName('b/', name)}`);
  return `${[...head, ...body].join('\n')}\n`;
}

const titles = { stage: 'Stage lines', unstage: 'Unstage lines', discard: 'Discard lines' } as const;

function repoPath(file: string): string {
  const clean = file.replaceAll('\\', '/');
  if (clean.startsWith('/') || /^[a-z]:/i.test(clean) || clean.split('/').some((part) => part === '..')) throw new Error(`"${file}" is not a path in the Repo.`);
  return clean;
}

const literal = (file: string): string => `:(literal)${repoPath(file)}`;

export function createLines(git: GitServer): LinesPart {
  async function read(folder: string, args: string[], kind: 'diff' | 'status'): Promise<string> {
    const result = await git.api.core.repos.read({ folder, args, kind, wait: 'user' });
    if (!result.ok) throw new Error(result.stderr.trim() === '' ? `git ${args[0]} failed: ${result.reason}.` : result.stderr.trim());
    if (result.cut) throw new Error('The diff of this file is too large to stage lines.');
    return result.stdout;
  }

  async function rawDiff(folder: string, file: string, oldPath: string | undefined, cached: boolean): Promise<{ raw: RawFile | null; untracked: boolean }> {
    const renamed = oldPath !== undefined && oldPath !== file;
    const args = ['diff', ...(cached ? ['--cached'] : []), '--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/', '-U3', renamed ? '-M' : '--no-renames', '--', ...(renamed ? [literal(oldPath)] : []), literal(file)];
    const output = await read(folder, args, 'diff');
    if (output.includes(notText)) throw new Error('The file is not UTF-8 text, so the page cannot stage its lines. Stage the whole file.');
    const raw = parseFileDiff(output);
    if (raw !== null || cached) return { raw, untracked: false };
    const known = await read(folder, ['ls-files', '-z', '--', literal(file)], 'status');
    if (known !== '') return { raw: null, untracked: false };
    const full = path.join(folder, ...repoPath(file).split('/'));
    const stat = await fs.promises.stat(full).catch(() => null);
    if (stat === null || !stat.isFile()) return { raw: null, untracked: true };
    if (stat.size > fileCut) throw new Error('The file is too large to stage lines.');
    const bytes = await fs.promises.readFile(full);
    if (bytes.subarray(0, 8000).includes(0)) throw new Error('The file is binary.');
    const text = bytes.toString('utf8');
    if (text.includes(notText)) throw new Error('The file is not UTF-8 text, so the page cannot stage its lines. Stage the whole file.');
    return { raw: newFileDiff(text), untracked: true };
  }

  return {
    data: {},
    actions: {
      applyLines: async ({ repo, path: file, oldPath, from, to, reverse, lines }) => {
        const action = from === 'worktree' && to === 'index' && !reverse ? 'stage' : from === 'index' && to === 'index' && reverse ? 'unstage' : from === 'worktree' && to === 'worktree' && reverse ? 'discard' : null;
        if (action === null) throw new Error('The page cannot apply lines in this way.');
        const folder = git.repos.pathOf(repo);
        if (folder === null) throw new Error('The Repo is not open.');
        const { raw, untracked } = await rawDiff(folder, file, oldPath, from === 'index');
        if (raw === null) return { stale: true as const };
        const picked = findLines(raw, lines);
        if (picked === null) return { stale: true as const };
        if (action === 'discard' && untracked && raw.hunks.every((hunk) => hunk.lines.every((line) => picked.has(line)))) throw new Error('Discard the whole file instead. It then goes to the Recycle Bin.');
        const patch = buildPatch(raw, picked, reverse, repoPath(file));
        if (patch === null) return { stale: true as const };
        const args = ['apply', ...(to === 'index' ? ['--cached'] : []), '--whitespace=nowarn', '{input}'];
        return git.queue.runOperation(repo, { kind: 'applyLines', title: titles[action], steps: [{ args, input: patch }], network: false });
      },
      linesPatch: async ({ repo, path: file, oldPath, staged, lines }) => {
        const folder = git.repos.pathOf(repo);
        if (folder === null) throw new Error('The Repo is not open.');
        const { raw } = await rawDiff(folder, file, oldPath, staged);
        const picked = raw === null ? null : findLines(raw, lines);
        const patch = raw === null || picked === null ? null : buildPatch(raw, picked, false, repoPath(file));
        return patch === null ? { stale: true as const } : { text: patch };
      },
    },
  };
}
