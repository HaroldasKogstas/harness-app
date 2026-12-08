import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { githubRepo } from '@harness/protocol/update';
import { changelogSection, compareVersions, makePublicCopy, newerVersion, previewRef, publicRef, releasePublicCopy, releaseRef, scanFile } from './public.ts';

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

test('a changelog section, the version compare, and the repo of a GitHub remote', () => {
  const text = '# Changelog\r\n\r\n## 0.10.0 - 2026-01-02\r\n\r\n### New\r\n\r\n- A Tab list.\r\n\r\n## 0.2.0 - 2025-12-01\r\n\r\n- A Sidebar.\r\n\r\n## 0.1.0\r\n';
  expect(changelogSection(text, '0.10.0')).toBe('### New\n\n- A Tab list.');
  expect(changelogSection(text, '0.2.0')).toBe('- A Sidebar.');
  expect(changelogSection(text, '0.1.0')).toBeNull();
  expect(changelogSection(text, '0.1')).toBeNull();
  expect(compareVersions('0.10.0', '0.9.1')).toBeGreaterThan(0);
  expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
  expect(newerVersion('0.3.0', undefined)).toBe(true);
  expect(newerVersion('0.3.0', '0.2.1')).toBe(true);
  expect(newerVersion('0.3.0', '0.3.0')).toBe(false);
  expect(newerVersion('0.2.9', '0.3.0')).toBe(false);
  expect(newerVersion('next', undefined)).toBe(false);
  expect(newerVersion(undefined, undefined)).toBe(false);
  expect(githubRepo('https://github.com/demo-owner/demo-app')).toBe('demo-owner/demo-app');
  expect(githubRepo('https://token@github.com/demo-owner/demo-app.git')).toBe('demo-owner/demo-app');
  expect(githubRepo('git@github.com:demo-owner/demo.app.git')).toBe('demo-owner/demo.app');
  expect(githubRepo('ssh://git@github.com/demo-owner/demo-app/')).toBe('demo-owner/demo-app');
  expect(githubRepo('https://example.com/demo-owner/demo-app')).toBeNull();
  expect(githubRepo('C:\\work\\public')).toBeNull();
});

test('a snapshot with a new version is named for it with its changelog section, and the release step refuses a snapshot with no new version or no section, moves release, pushes the tag, and on a second run does only what is missing', async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-public-'));
  git(tmp, 'init', '-q', '--bare', '-b', 'main', 'public');
  git(tmp, 'init', '-q', '-b', 'master', 'checkout');
  const checkout = path.join(tmp, 'checkout');
  const remote = path.join(tmp, 'public');
  for (const [key, value] of [['user.name', 'Private Name'], ['user.email', 'private@example.com'], ['core.autocrlf', 'false']]) git(checkout, 'config', key!, value!);
  const commit = (file: string, text = file): void => {
    fs.writeFileSync(path.join(checkout, file), text);
    git(checkout, 'add', '--', file);
    git(checkout, 'commit', '-q', '-m', `Add ${file}`);
  };
  const version = (number: string): void => commit('package.json', JSON.stringify({ name: 'demo', version: number }));
  const changelog = (...numbers: string[]): void => commit('CHANGELOG.md', ['# Changelog', ...numbers.map((number) => `## ${number} - 2026-01-02\n\n### New\n\n- The line of ${number}.`)].join('\n\n'));
  const publish = async (): Promise<string> => {
    await makePublicCopy(checkout, { remote, name: 'Public Name', email: 'public@example.com', deny: ['secret-game'] }, new Set(), true, new Date('2026-01-02T10:00:00Z'));
    return git(checkout, 'rev-parse', publicRef);
  };
  const release = () => releasePublicCopy(checkout, remote);
  const message = (ref: string): string => git(checkout, 'log', '-1', '--format=%B', ref);
  const lines = (...texts: string[]): string => [...texts, 'The remote is no GitHub address, so no GitHub Release was made.'].join('\n');

  commit('a.txt');
  expect(await release()).toMatchObject({ ok: false, text: expect.stringContaining('No pushed snapshot') });
  expect(git(remote, 'for-each-ref')).toBe('');

  await publish();
  expect(message(publicRef)).toBe('Harness snapshot 2026-01-02');
  expect(await release()).toMatchObject({ ok: false, text: expect.stringContaining('has no version in package.json') });
  expect(git(remote, 'for-each-ref', '--format=%(refname)')).toBe('refs/heads/main');

  version('0.1.0');
  await publish();
  expect(message(publicRef)).toBe('Harness 0.1.0');
  expect(await release()).toMatchObject({ ok: false, text: expect.stringContaining('has no section "## 0.1.0"') });
  expect(git(remote, 'for-each-ref', '--format=%(refname)')).toBe('refs/heads/main');

  changelog('0.1.0');
  const first = await publish();
  const one = first.slice(0, 8);
  expect(message(publicRef)).toBe('Harness 0.1.0\n\n### New\n\n- The line of 0.1.0.');
  expect(await release()).toEqual({ ok: true, text: lines(`Made release at ${one} (Harness 0.1.0).`, `Pushed the tag v0.1.0 at ${one}.`) });
  expect(git(remote, 'rev-parse', 'release')).toBe(first);
  expect(git(remote, 'cat-file', '-t', 'refs/tags/v0.1.0')).toBe('commit');
  expect(git(remote, 'rev-parse', 'refs/tags/v0.1.0')).toBe(first);
  expect(git(checkout, 'rev-parse', releaseRef)).toBe(first);
  expect(await release()).toEqual({ ok: true, text: lines(`release is already at ${one} (Harness 0.1.0).`, `The tag v0.1.0 is already at ${one}.`) });

  git(remote, 'update-ref', '-d', 'refs/tags/v0.1.0');
  expect(await release()).toEqual({ ok: true, text: lines(`release is already at ${one} (Harness 0.1.0).`, `Pushed the tag v0.1.0 at ${one}.`) });

  commit('b.txt');
  await publish();
  expect(message(publicRef)).toBe('Harness snapshot 2026-01-02');
  expect(await release()).toMatchObject({ ok: false, text: expect.stringContaining('release already has 0.1.0') });
  expect(git(remote, 'rev-parse', 'release')).toBe(first);

  version('0.2.0');
  changelog('0.2.0', '0.1.0');
  const second = await publish();
  expect(message(publicRef)).toBe('Harness 0.2.0\n\n### New\n\n- The line of 0.2.0.');
  expect(await release()).toEqual({ ok: true, text: lines(`Moved release from ${one} to ${second.slice(0, 8)} (Harness 0.2.0).`, `Pushed the tag v0.2.0 at ${second.slice(0, 8)}.`) });
  expect(git(remote, 'rev-parse', 'release')).toBe(second);

  git(remote, 'update-ref', 'refs/tags/v0.3.0', first);
  version('0.3.0');
  changelog('0.3.0');
  await publish();
  expect(await release()).toMatchObject({ ok: false, text: expect.stringContaining('never moves a tag') });
  expect(git(remote, 'rev-parse', 'refs/tags/v0.3.0')).toBe(first);

  git(checkout, 'update-ref', publicRef, first);
  expect(await release()).toMatchObject({ ok: false });
  expect(git(remote, 'rev-parse', 'release')).not.toBe(first);
});
