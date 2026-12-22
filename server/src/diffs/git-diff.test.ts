import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { linesOfHunks } from '@harness/protocol/diffs';
import { gitEnv } from '../worktrees.ts';
import { gitBaseText, gitDiff } from './git-diff.ts';

let repo: string;

const run = (...args: string[]): string => execFileSync('git', args, { cwd: repo, env: gitEnv(), encoding: 'utf8', windowsHide: true });
const write = (name: string, text: string | Buffer): void => fs.writeFileSync(path.join(repo, name), text);

beforeEach(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-git-diff-'));
  run('init', '-q', '-b', 'main');
  run('config', 'user.email', 'test@example.com');
  run('config', 'user.name', 'Test');
  run('config', 'core.autocrlf', 'false');
  write('.gitignore', 'ignored.txt\n');
  write('a.txt', 'one\ntwo\nthree\n');
  write('b.txt', 'keep\n');
  write('gone.txt', 'bye\n');
  run('add', '-A');
  run('commit', '-q', '-m', 'start');
});

afterEach(() => fs.rmSync(repo, { recursive: true, force: true }));

test('a file name with spaces has no tab at its end, and the note of a missing last line end counts as no line', async () => {
  write('two words.txt', 'one\ntwo');
  run('add', '-A');
  run('commit', '-q', '-m', 'A name with a space');
  write('two words.txt', 'one\ntwo\n');
  const [file] = (await gitDiff(repo, 'uncommitted')) ?? [];
  expect(path.basename(file?.path ?? '')).toBe('two words.txt');
  expect(linesOfHunks(file?.hunks ?? []).map(({ kind, old, now, noEnd }) => [kind, old, now, noEnd])).toEqual([[' ', 1, 1, undefined], ['-', 2, null, true], ['+', null, 2, undefined]]);
});

const summary = (files: Awaited<ReturnType<typeof gitDiff>>) => (files ?? []).map((file) => ({ name: path.basename(file.path), added: file.added, removed: file.removed, created: file.created, deleted: file.deleted, binary: file.binary }));

test('the git diffs of one folder and kind run one at a time, and the calls during a run share one later run', async () => {
  const first = gitDiff(repo, 'uncommitted');
  const second = gitDiff(repo, 'uncommitted');
  const third = gitDiff(repo, 'uncommitted');
  expect(second).toBe(third);
  expect(second).not.toBe(first);
  write('b.txt', 'keep\nmore\n');
  await first;
  expect(summary(await second).map((file) => file.name)).toEqual(['b.txt']);
});

test('Uncommitted holds the staged and the unstaged changes, new files, and deleted files, and no ignored files', async () => {
  write('a.txt', 'one\nTWO\nthree\n');
  run('add', 'a.txt');
  write('b.txt', 'keep\nmore\n');
  fs.rmSync(path.join(repo, 'gone.txt'));
  write('new.txt', 'fresh\nfile\n');
  write('ignored.txt', 'secret\n');
  write('logo.bin', Buffer.from([0, 1, 2]));

  const files = await gitDiff(repo, 'uncommitted');

  expect(summary(files)).toEqual([
    { name: 'a.txt', added: 1, removed: 1, created: false, deleted: false, binary: null },
    { name: 'b.txt', added: 1, removed: 0, created: false, deleted: false, binary: null },
    { name: 'gone.txt', added: 0, removed: 1, created: false, deleted: true, binary: null },
    { name: 'logo.bin', added: 0, removed: 0, created: true, deleted: false, binary: { oldSize: 0, newSize: 3 } },
    { name: 'new.txt', added: 2, removed: 0, created: true, deleted: false, binary: null },
  ]);
  expect(files?.[0]?.path).toBe(path.join(repo, 'a.txt'));
  expect(files?.[0]?.hunks[0]?.lines).toEqual([' one', '-two', '+TWO', ' three']);
});

test('Branch holds the changes since the merge base with main, with the uncommitted changes, and a folder with no git has no git diffs', async () => {
  run('checkout', '-q', '-b', 'feature');
  write('a.txt', 'one\ntwo\nthree\nfour\n');
  run('commit', '-q', '-am', 'four');
  run('checkout', '-q', 'main');
  write('b.txt', 'main moved\n');
  run('commit', '-q', '-am', 'main moved');
  run('checkout', '-q', 'feature');
  write('c.txt', 'uncommitted\n');

  expect(summary(await gitDiff(repo, 'branch')).map((file) => file.name)).toEqual(['a.txt', 'c.txt']);
  expect(summary(await gitDiff(repo, 'uncommitted')).map((file) => file.name)).toEqual(['c.txt']);

  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-no-git-'));
  try {
    expect(await gitDiff(plain, 'uncommitted')).toBeNull();
  } finally {
    fs.rmSync(plain, { recursive: true, force: true });
  }
});

test('the old text of a file in Uncommitted is its text at HEAD, and a new file has an empty old text', async () => {
  write('a.txt', 'changed\n');
  write('new.txt', 'fresh\n');
  expect(await gitBaseText(repo, 'uncommitted', path.join(repo, 'a.txt'))).toBe('one\ntwo\nthree\n');
  expect(await gitBaseText(repo, 'uncommitted', path.join(repo, 'new.txt'))).toBe('');
});

test('the git diffs run no LFS filter, so a stuck LFS filter cannot hold them, and a changed LFS file shows as a binary file with its sizes', async () => {
  write('song.bank', Buffer.from([0, 1, 2, 3]));
  run('add', 'song.bank');
  run('commit', '-q', '-m', 'bank');
  write('.gitattributes', '*.bank filter=lfs diff=lfs -text\n');
  run('config', 'filter.lfs.process', 'sleep 25');
  run('config', 'filter.lfs.required', 'true');
  write('song.bank', Buffer.from([4, 5, 6, 7, 8]));
  const started = Date.now();
  const files = await gitDiff(repo, 'uncommitted');
  expect(Date.now() - started).toBeLessThan(10_000);
  expect(summary(files).find((file) => file.name === 'song.bank')).toEqual({ name: 'song.bank', added: 0, removed: 0, created: false, deleted: false, binary: { oldSize: 4, newSize: 5 } });
});

test('a git diff never writes the index, so it never takes index.lock while the user runs git', async () => {
  write('b.txt', 'keep\nmore\n');
  const index = path.join(repo, '.git', 'index');
  const old = new Date(Date.now() - 60_000);
  for (const name of ['a.txt', 'gone.txt']) fs.utimesSync(path.join(repo, name), old, old);
  const before = fs.statSync(index).mtimeMs;
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(summary(await gitDiff(repo, 'uncommitted')).map((file) => file.name)).toEqual(['b.txt']);
  expect(fs.statSync(index).mtimeMs).toBe(before);
});

test('a diff above the cap shows the files before the cut with their lines, and the rest with their counts as large files', async () => {
  write('a.txt', 'one\nTWO\nthree\n');
  write('big.txt', 'made-up changed line of text\n'.repeat(200_000));
  write('c.txt', 'after\n');
  run('add', 'big.txt', 'c.txt');
  const files = await gitDiff(repo, 'uncommitted');
  expect(summary(files)).toEqual([
    { name: 'a.txt', added: 1, removed: 1, created: false, deleted: false, binary: null },
    { name: 'big.txt', added: 200_000, removed: 0, created: true, deleted: false, binary: { oldSize: 0, newSize: 5_800_000, large: true } },
    { name: 'c.txt', added: 1, removed: 0, created: true, deleted: false, binary: { oldSize: 0, newSize: 6, large: true } },
  ]);
  expect(files?.[1]?.hunks).toEqual([]);
  expect(JSON.stringify(files).length).toBeLessThan(10_000);
});

test('only the first 200 untracked files get lines, and the untracked text that gets lines stays under its cap', async () => {
  for (let index = 0; index < 500; index++) write(`new-${String(index).padStart(3, '0')}.txt`, `line ${index}\n`);
  const files = (await gitDiff(repo, 'uncommitted')) ?? [];
  expect(files.filter((file) => file.binary === null).length).toBe(200);
  expect(files.filter((file) => file.binary?.large === true).length).toBe(300);

  for (const name of fs.readdirSync(repo).filter((item) => item.startsWith('new-'))) fs.rmSync(path.join(repo, name));
  for (const name of ['x.log', 'y.log', 'z.log']) write(name, 'made-up log line\n'.repeat(90_000));
  expect(summary(await gitDiff(repo, 'uncommitted')).map((file) => [file.name, file.binary?.large ?? false])).toEqual([
    ['x.log', false],
    ['y.log', false],
    ['z.log', true],
  ]);
});

test('a large untracked text file and a large untracked binary file show as size rows, and neither is read whole', async () => {
  write('big.log', 'made-up log line\n'.repeat(200_000));
  const binary = Buffer.alloc(10 * 1024 * 1024, 1);
  binary[5] = 0;
  write('big.bin', binary);
  const read = vi.spyOn(fs, 'readFileSync');
  const files = await gitDiff(repo, 'uncommitted');
  const whole = read.mock.calls.filter(([file]) => /big\.(log|bin)$/.test(String(file)));
  read.mockRestore();
  expect(whole).toEqual([]);
  expect(summary(files).filter((file) => file.name.startsWith('big.'))).toEqual([
    { name: 'big.bin', added: 0, removed: 0, created: true, deleted: false, binary: { oldSize: 0, newSize: 10 * 1024 * 1024 } },
    { name: 'big.log', added: 0, removed: 0, created: true, deleted: false, binary: { oldSize: 0, newSize: 3_400_000, large: true } },
  ]);
});
