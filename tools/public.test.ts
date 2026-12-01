import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { makePublicCopy, previewRef, publicRef, releasePublicCopy, releaseRef, scanFile } from './public.ts';

const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_')));
const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, env, encoding: 'utf8', windowsHide: true }).trim();
let tmp = '';

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

test('the scan finds a deny term in a file name and in the text in each case, a key, and the ID of a real Session, and it passes made-up data', () => {
  const real = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
  const scan = (file: string, text: string): Array<[number, string]> => scanFile(file, text, ['realname', 'secret-game'], new Set([real])).map((hit) => [hit.line, hit.what]);

  expect(scan('docs/a.md', 'one\nC:\\Users\\RealName\\x\n')).toEqual([[2, '"realname"']]);
  expect(scan('test/Secret-Game.ts', 'x')).toEqual([[0, '"secret-game" in the file name']]);
  expect(scan('a.ts', `a\nb\nconst key = '${'sk-ant-'}${'a'.repeat(20)}';`)).toEqual([[3, 'an Anthropic key']]);
  expect(scan('a.jsonl', `{"sessionId":"${real}"}`)).toEqual([[1, 'the ID of a real Session']]);
  expect(scan('a.ts', 'C:\\work\\demo and 10000000-0000-4000-8000-000000000001')).toEqual([]);
});

test('npm run public makes a commit with the tracked files of master and no private history, refuses private data, pushes only with --push, and a preview that was not pushed is never a parent', async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-public-'));
  git(tmp, 'init', '-q', '--bare', '-b', 'main', 'public');
  git(tmp, 'init', '-q', '-b', 'master', 'checkout');
  const checkout = path.join(tmp, 'checkout');
  const remote = path.join(tmp, 'public');
  for (const [key, value] of [['user.name', 'Private Name'], ['user.email', 'private@example.com'], ['core.autocrlf', 'false']]) git(checkout, 'config', key!, value!);
  const commit = (file: string, text: string, message: string): void => {
    fs.writeFileSync(path.join(checkout, file), text);
    git(checkout, 'add', '--', file);
    git(checkout, 'commit', '-q', '-m', message);
  };
  const run = (push = false) => makePublicCopy(checkout, { remote, name: 'Public Name', email: 'public@example.com', deny: ['Secret-Game'] }, new Set(), push, new Date('2026-01-02T23:04:05+02:00'));
  const refs = (): string => git(checkout, 'for-each-ref', '--format=%(refname)', 'refs/public');

  commit('notes.txt', 'the secret-game plan', 'Private start');
  const refused = await run();
  expect(refused.ok).toBe(false);
  expect(refused.text).toContain('notes.txt:1');
  expect(refs()).toBe('');

  commit('notes.txt', 'the demo plan', 'Private fix');
  fs.writeFileSync(path.join(checkout, 'untracked.txt'), 'secret-game');
  expect(await run()).toMatchObject({ ok: true });
  expect(refs()).toBe(previewRef);
  expect(git(checkout, 'log', '--date=raw', '--format=%an <%ae> %ad %cn <%ce> %cd %s', previewRef)).toBe('Public Name <public@example.com> 1767387845 +0000 Public Name <public@example.com> 1767387845 +0000 Harness snapshot 2026-01-02');
  expect(git(checkout, 'rev-parse', `${previewRef}^{tree}`)).toBe(git(checkout, 'rev-parse', 'HEAD^{tree}'));
  expect(git(remote, 'for-each-ref')).toBe('');

  commit('more.txt', 'more', 'Private more');
  expect(await run(true)).toMatchObject({ ok: true });
  expect(refs()).toBe(publicRef);
  expect(git(remote, 'log', '--all', '--format=%an %s')).toBe('Public Name Harness snapshot 2026-01-02');
  expect(git(remote, 'ls-tree', '-r', '--name-only', 'main')).toBe('more.txt\nnotes.txt');
  expect((await run(true)).text).toContain('No change');

  commit('last.txt', 'last', 'Private last');
  expect(await run(true)).toMatchObject({ ok: true });
  expect(git(remote, 'rev-list', '--count', 'main')).toBe('2');
  expect(git(remote, 'rev-list', '--all', '--objects')).not.toContain(git(checkout, 'rev-parse', 'HEAD~3:notes.txt'));
});

test('the release step points release of the remote at the last pushed snapshot, records it, refuses with no snapshot, and never moves release backward', async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-public-'));
  git(tmp, 'init', '-q', '--bare', '-b', 'main', 'public');
  git(tmp, 'init', '-q', '-b', 'master', 'checkout');
  const checkout = path.join(tmp, 'checkout');
  const remote = path.join(tmp, 'public');
  for (const [key, value] of [['user.name', 'Private Name'], ['user.email', 'private@example.com'], ['core.autocrlf', 'false']]) git(checkout, 'config', key!, value!);
  const commit = (file: string): void => {
    fs.writeFileSync(path.join(checkout, file), file);
    git(checkout, 'add', '--', file);
    git(checkout, 'commit', '-q', '-m', `Add ${file}`);
  };
  const publish = () => makePublicCopy(checkout, { remote, name: 'Public Name', email: 'public@example.com', deny: ['secret-game'] }, new Set(), true, new Date('2026-01-02T10:00:00Z'));
  const release = () => releasePublicCopy(checkout, remote);

  commit('a.txt');
  expect(await release()).toMatchObject({ ok: false, text: expect.stringContaining('No pushed snapshot') });
  expect(git(remote, 'for-each-ref')).toBe('');

  await publish();
  const first = git(checkout, 'rev-parse', publicRef);
  expect(await release()).toEqual({ ok: true, text: `Made release at ${first.slice(0, 8)} (Harness snapshot 2026-01-02).` });
  expect(git(remote, 'rev-parse', 'release')).toBe(first);
  expect(git(checkout, 'rev-parse', releaseRef)).toBe(first);
  expect((await release()).text).toContain('already at');

  commit('b.txt');
  await publish();
  const second = git(checkout, 'rev-parse', publicRef);
  expect(git(remote, 'rev-parse', 'release')).toBe(first);
  expect(await release()).toEqual({ ok: true, text: `Moved release from ${first.slice(0, 8)} to ${second.slice(0, 8)} (Harness snapshot 2026-01-02).` });
  expect(git(remote, 'rev-parse', 'release')).toBe(second);

  git(checkout, 'update-ref', publicRef, first);
  expect(await release()).toMatchObject({ ok: false, text: expect.stringContaining('never moves release backward') });
  expect(git(remote, 'rev-parse', 'release')).toBe(second);
});
