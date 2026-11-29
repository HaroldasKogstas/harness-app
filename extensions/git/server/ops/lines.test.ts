import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { parseGitDiff, type GitOperationStart, type GitRead, type GitReadResult } from '@harness/extension-api';
import type { GitServer } from '../../server.ts';
import { createLines } from './lines.ts';

type Op = 'stage' | 'unstage' | 'discard';

type Case = { name: string; op: Op; file?: string; old?: string; head?: string | null; index?: string | null; work?: string | null; pick: string[]; expect: string | null; crlf?: boolean };

const numbered = (count: number, change: Record<number, string> = {}): string => Array.from({ length: count }, (_, at) => `${change[at + 1] ?? `line ${at + 1}`}\n`).join('');

const cases: Case[] = [
  { name: 'stage the first line', op: 'stage', index: 'b\nc\n', work: 'a\nb\nc\n', pick: ['+a'], expect: 'a\nb\nc\n' },
  { name: 'stage the last line', op: 'stage', index: 'a\nb\n', work: 'a\nb\nc\n', pick: ['+c'], expect: 'a\nb\nc\n' },
  { name: 'stage one of two added lines next to each other', op: 'stage', index: 'a\nd\n', work: 'a\nb\nc\nd\n', pick: ['+c'], expect: 'a\nc\nd\n' },
  { name: 'stage one of two removed lines', op: 'stage', index: 'a\nb\nc\nd\n', work: 'a\nd\n', pick: ['-c'], expect: 'a\nb\nd\n' },
  { name: 'stage only the added line of a changed line', op: 'stage', index: 'a\nb\nc\n', work: 'a\nB\nc\n', pick: ['+B'], expect: 'a\nb\nB\nc\n' },
  { name: 'stage only the removed line of a changed line', op: 'stage', index: 'a\nb\nc\n', work: 'a\nB\nc\n', pick: ['-b'], expect: 'a\nc\n' },
  { name: 'stage the second of two hunks', op: 'stage', index: numbered(20), work: numbered(20, { 2: 'two', 18: 'eighteen' }), pick: ['-line 18', '+eighteen'], expect: numbered(20, { 18: 'eighteen' }) },
  { name: 'stage lines of two hunks that change the line count', op: 'stage', index: numbered(20), work: `${numbered(20, { 2: 'two' })}`.replace('line 17\n', ''), pick: ['+two', '-line 17'], expect: numbered(20).replace('line 2\n', 'line 2\ntwo\n').replace('line 17\n', '') },
  { name: 'stage a line of a file with CRLF', op: 'stage', index: 'a\r\nb\r\n', work: 'a\r\nx\r\ny\r\nb\r\n', pick: ['+y'], expect: 'a\r\ny\r\nb\r\n' },
  { name: 'stage a line after a last line with no line end', op: 'stage', index: 'a\nb', work: 'a\nb\nc', pick: ['+c'], expect: 'a\nb\nc' },
  { name: 'stage a change in a file with no line end', op: 'stage', index: 'a\nb\nc', work: 'A\nb\nc', pick: ['-a', '+A'], expect: 'A\nb\nc' },
  { name: 'stage the removal of the last line end', op: 'stage', index: 'a\nb\n', work: 'a\nb', pick: ['-b', '+b'], expect: 'a\nb' },
  { name: 'stage the last line of a file with no line end, but not the line end of the line before', op: 'stage', index: 'a\nb', work: 'a\nB\nc', pick: ['+c'], expect: 'a\nb\nc' },
  { name: 'stage two lines of an untracked file', op: 'stage', head: null, index: null, work: 'a\nb\nc\nd\n', pick: ['+b', '+c'], expect: 'b\nc\n' },
  { name: 'stage the last line of an untracked file with no line end', op: 'stage', head: null, index: null, work: 'a\nb', pick: ['+b'], expect: 'b' },
  { name: 'stage all lines of a deleted file', op: 'stage', index: 'a\nb\n', work: null, pick: ['-a', '-b'], expect: null },
  { name: 'stage one line of a deleted file', op: 'stage', index: 'a\nb\n', work: null, pick: ['-a'], expect: 'b\n' },
  { name: 'stage a line of a file with spaces and other letters in its name', op: 'stage', file: 'dir with space/tëst #1.txt', index: 'a\n', work: 'a\nb\nc\n', pick: ['+c'], expect: 'a\nc\n' },
  { name: 'stage a line of a file with a blank context line', op: 'stage', index: 'a\n\nb\n', work: 'a\n\nx\nb\n', pick: ['+x'], expect: 'a\n\nx\nb\n' },
  { name: 'unstage one of two added lines', op: 'unstage', head: 'a\nd\n', index: 'a\nb\nc\nd\n', pick: ['+b'], expect: 'a\nc\nd\n' },
  { name: 'unstage a removed line', op: 'unstage', head: 'a\nb\nc\n', index: 'a\nc\n', pick: ['-b'], expect: 'a\nb\nc\n' },
  { name: 'unstage the first line', op: 'unstage', head: 'b\nc\n', index: 'a\nb\nc\n', pick: ['+a'], expect: 'b\nc\n' },
  { name: 'unstage the second of two hunks', op: 'unstage', head: numbered(20), index: numbered(20, { 2: 'two', 18: 'eighteen' }), pick: ['-line 18', '+eighteen'], expect: numbered(20, { 2: 'two' }) },
  { name: 'unstage all lines of a new file', op: 'unstage', head: null, index: 'a\nb\n', pick: ['+a', '+b'], expect: null },
  { name: 'unstage one line of a new file', op: 'unstage', head: null, index: 'a\nb\n', pick: ['+a'], expect: 'b\n' },
  { name: 'unstage all of a staged deletion', op: 'unstage', head: 'a\nb\n', index: null, pick: ['-a', '-b'], expect: 'a\nb\n' },
  { name: 'unstage part of a staged deletion', op: 'unstage', head: 'a\nb\n', index: null, pick: ['-b'], expect: 'b\n' },
  { name: 'unstage the added line end of the last line', op: 'unstage', head: 'a\nb', index: 'a\nb\nc\n', pick: ['+c'], expect: 'a\nb\n' },
  { name: 'unstage a line of a file with CRLF', op: 'unstage', head: 'a\r\nb\r\n', index: 'a\r\nx\r\nb\r\n', pick: ['+x'], expect: 'a\r\nb\r\n' },
  { name: 'unstage a line of a renamed file and keep the rename', op: 'unstage', old: 'before.txt', file: 'after.txt', head: numbered(12), index: numbered(12, { 6: 'six' }), pick: ['-line 6', '+six'], expect: numbered(12) },
  { name: 'discard one added line', op: 'discard', index: 'a\nb\n', work: 'a\nx\nb\ny\n', pick: ['+x'], expect: 'a\nb\ny\n' },
  { name: 'discard a removed line', op: 'discard', index: 'a\nb\nc\n', work: 'a\nc\n', pick: ['-b'], expect: 'a\nb\nc\n' },
  { name: 'discard only the added line of a changed line', op: 'discard', index: 'a\nb\nc\n', work: 'a\nB\nc\n', pick: ['+B'], expect: 'a\nc\n' },
  { name: 'discard a line of a file with CRLF', op: 'discard', index: 'a\r\nb\r\n', work: 'a\r\nx\r\nb\r\n', pick: ['+x'], expect: 'a\r\nb\r\n' },
  { name: 'discard a line with autocrlf, and keep CRLF in the file', op: 'discard', crlf: true, index: 'a\nb\nc\n', work: 'a\r\nx\r\nb\r\nc\r\n', pick: ['+x'], expect: 'a\r\nb\r\nc\r\n' },
  { name: 'discard a line of an untracked file', op: 'discard', head: null, index: null, work: 'a\nb\nc\n', pick: ['+b'], expect: 'a\nc\n' },
  { name: 'discard all lines of a deleted file', op: 'discard', index: 'a\nb\n', work: null, pick: ['-a', '-b'], expect: 'a\nb\n' },
  { name: 'discard one line of a deleted file', op: 'discard', index: 'a\nb\n', work: null, pick: ['-b'], expect: 'b\n' },
  { name: 'discard an added last line and keep the added line end', op: 'discard', index: 'a\nb', work: 'a\nb\nc', pick: ['+c'], expect: 'a\nb\n' },
  { name: 'discard the second of two hunks', op: 'discard', index: numbered(20), work: numbered(20, { 2: 'two', 18: 'eighteen' }), pick: ['-line 18', '+eighteen'], expect: numbered(20, { 2: 'two' }) },
];

let root: string;
const repos: Record<'plain' | 'crlf', string> = { plain: '', crlf: '' };
let env: NodeJS.ProcessEnv;
let lines: ReturnType<typeof createLines>;

const run = (cwd: string, args: string[], input?: string): string => execFileSync('git', args, { cwd, env, encoding: 'utf8', windowsHide: true, ...(input === undefined ? {} : { input }) });

const fileOf = (item: Case, at: number): string => item.file ?? `case-${at}.txt`;
const repoOf = (item: Case): string => (item.crlf === true ? repos.crlf : repos.plain);
const headOf = (item: Case): string | null => (item.head === undefined ? (item.index ?? null) : item.head);
const indexOf = (item: Case): string | null => (item.index === undefined ? headOf(item) : item.index);
const workOf = (item: Case): string | null => (item.work === undefined ? indexOf(item) : item.work);

function read(request: GitRead): Promise<GitReadResult> {
  try {
    return Promise.resolve({ ok: true, stdout: run(request.folder, ['-c', 'core.quotepath=off', ...request.args], request.input), cut: false });
  } catch (error) {
    return Promise.resolve({ ok: false, reason: 'failed', code: 1, stderr: String((error as { stderr?: string }).stderr ?? error) });
  }
}

function runOperation(repo: string, start: Omit<GitOperationStart, 'folder'>) {
  let state: 'done' | 'failed' = 'done';
  let output = '';
  for (const step of start.steps) {
    const patch = path.join(root, `patch-${Math.random().toString(36).slice(2)}.diff`);
    fs.writeFileSync(patch, step.input ?? '');
    try {
      run(repo, step.args.map((arg) => (arg === '{input}' ? patch : arg)));
    } catch (error) {
      state = 'failed';
      output = `${String((error as { stderr?: string }).stderr ?? error)}\n${step.input ?? ''}`;
    }
  }
  return Promise.resolve({ operation: { state, output } });
}

function indexText(repo: string, file: string): string | null {
  if (run(repo, ['ls-files', '-z', '--', `:(literal)${file}`]) === '') return null;
  return execFileSync('git', ['cat-file', 'blob', `:${file}`], { cwd: repo, env, windowsHide: true }).toString('utf8');
}

function workText(repo: string, file: string): string | null {
  const full = path.join(repo, file);
  return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null;
}

function write(repo: string, file: string, text: string | null): void {
  const full = path.join(repo, file);
  if (text === null) fs.rmSync(full, { force: true });
  else {
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }
}

function shownLines(item: Case, at: number) {
  const repo = repoOf(item);
  const file = fileOf(item, at);
  const cached = item.op === 'unstage';
  const output = run(repo, ['-c', 'core.quotepath=off', 'diff', ...(cached ? ['--cached'] : []), '--no-color', '-M', '--', ...(item.old === undefined ? [] : [item.old]), file]);
  const hunks = parseGitDiff(output, '').find((change) => change.path === file)?.hunks ?? [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 0, lines: (workText(repo, file) ?? '').replace(/\n$/, '').split('\n').map((text) => `+${text.replace(/\r$/, '')}`) }];
  return hunks.flatMap((hunk) => {
    let old = hunk.oldStart;
    let now = hunk.newStart;
    return hunk.lines.map((text) => {
      const kind = text[0] as ' ' | '+' | '-';
      const line = { kind, text: text.slice(1), old: kind === '+' ? null : old, now: kind === '-' ? null : now };
      if (kind !== '+') old++;
      if (kind !== '-') now++;
      return line;
    });
  });
}

beforeAll(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-lines-')));
  const config = path.join(root, 'gitconfig');
  fs.writeFileSync(config, '[user]\n\tname = Fixture\n\temail = fixture@example.com\n[core]\n\tautocrlf = false\n');
  const kept = Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_'));
  env = { ...Object.fromEntries(kept), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
  for (const name of ['plain', 'crlf'] as const) {
    const repo = path.join(root, name);
    fs.mkdirSync(repo);
    repos[name] = repo;
    run(repo, ['init', '-q', '-b', 'main']);
    fs.writeFileSync(path.join(repo, 'README.md'), 'fixture\n');
    run(repo, ['add', '--', 'README.md']);
  }
  cases.forEach((item, at) => {
    const head = headOf(item);
    if (head === null) return;
    write(repoOf(item), item.old ?? fileOf(item, at), head);
    run(repoOf(item), ['add', '--', item.old ?? fileOf(item, at)]);
  });
  for (const repo of Object.values(repos)) run(repo, ['commit', '-q', '-m', 'Start']);
  run(repos.crlf, ['config', 'core.autocrlf', 'true']);
  cases.forEach((item, at) => {
    const repo = repoOf(item);
    const file = fileOf(item, at);
    const index = indexOf(item);
    if (item.old !== undefined) {
      run(repo, ['rm', '-q', '--cached', '--', item.old]);
      fs.rmSync(path.join(repo, item.old));
    }
    if (index === null) {
      if (headOf(item) !== null) run(repo, ['rm', '-q', '--cached', '--', file]);
    } else if (index !== headOf(item) || item.old !== undefined) {
      const sha = run(repo, ['hash-object', '-w', '--no-filters', '--stdin'], index).trim();
      run(repo, ['update-index', '--add', '--cacheinfo', `100644,${sha},${file}`]);
    }
    write(repo, file, workOf(item));
  });
  lines = createLines({
    api: { core: { repos: { read } } },
    repos: { pathOf: (repo: string) => repo },
    queue: { runOperation },
  } as unknown as GitServer);
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const moves = { stage: { from: 'worktree', to: 'index', reverse: false }, unstage: { from: 'index', to: 'index', reverse: true }, discard: { from: 'worktree', to: 'worktree', reverse: true } } as const;

test.each(cases.map((item, at) => [item.name, item, at] as const))('%s', async (_name, item, at) => {
  const repo = repoOf(item);
  const file = fileOf(item, at);
  const shown = shownLines(item, at);
  const wanted = item.pick.map((pick) => {
    const line = shown.find((candidate) => `${candidate.kind}${candidate.text}` === pick);
    if (line === undefined) throw new Error(`No line ${pick} in the diff.`);
    return { old: line.old, now: line.now, text: line.text };
  });
  const before = { index: indexText(repo, file), work: workText(repo, file) };
  const result = await lines.actions.applyLines({ repo, path: file, ...(item.old === undefined ? {} : { oldPath: item.old }), ...moves[item.op], stamp: '', lines: wanted });
  expect('operation' in result ? [result.operation.state, result.operation.output] : result).toEqual(['done', '']);
  if (item.op === 'discard') {
    expect(workText(repo, file)).toBe(item.expect);
    expect(indexText(repo, file)).toBe(before.index);
  } else {
    expect(indexText(repo, file)).toBe(item.expect);
    expect(workText(repo, file)).toBe(before.work);
  }
  if (item.old !== undefined) expect(indexText(repo, item.old)).toBeNull();
});

test('lines that are no longer in the diff give stale, and nothing changes', async () => {
  const repo = repos.plain;
  write(repo, 'stale.txt', 'a\nb\n');
  run(repo, ['add', '--', 'stale.txt']);
  write(repo, 'stale.txt', 'a\nx\nb\n');
  const result = await lines.actions.applyLines({ repo, path: 'stale.txt', ...moves.stage, stamp: '', lines: [{ old: null, now: 2, text: 'y' }] });
  expect(result).toEqual({ stale: true });
  const moved = await lines.actions.applyLines({ repo, path: 'stale.txt', ...moves.stage, stamp: '', lines: [{ old: null, now: 3, text: 'x' }] });
  expect(moved).toEqual({ stale: true });
  expect(indexText(repo, 'stale.txt')).toBe('a\nb\n');
});

test('a discard of all lines of an untracked file refuses, so the file goes to the Recycle Bin through the file discard', async () => {
  const repo = repos.plain;
  write(repo, 'new.txt', 'a\nb\n');
  await expect(lines.actions.applyLines({ repo, path: 'new.txt', ...moves.discard, stamp: '', lines: [{ old: null, now: 1, text: 'a' }, { old: null, now: 2, text: 'b' }] })).rejects.toThrow('Recycle Bin');
  expect(workText(repo, 'new.txt')).toBe('a\nb\n');
});
