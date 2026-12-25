import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, vi } from 'vitest';
import type { GitRead } from '@harness/extension-api';
import type { GitServer } from '../server.ts';
import { createRefs, parseRemoteUrls, parseSubmodules, readRefs } from './refs.ts';

const folder = 'C:\\work\\repo';
const main = 'a'.repeat(40);
const tagObject = 'b'.repeat(40);
const other = 'c'.repeat(40);

const row = (...fields: string[]): string => `${fields.join('\0')}\n`;

const outputs: Record<string, string> = {
  'for-each-ref': [
    row('refs/heads/main', main, 'commit', '', 'origin/main', 'ahead 2, behind 1', '*', 'C:/work/repo', '1767225780', 'Main work'),
    row('refs/heads/old', other, 'commit', '', 'origin/old', 'gone', ' ', '', '1767225000', 'Old work'),
    row('refs/heads/feature/wt', other, 'commit', '', '', '', ' ', 'C:/work/repo-wt', '1767225100', 'Worktree work'),
    row('refs/remotes/origin/HEAD', main, 'commit', '', '', '', ' ', '', '1767225780', 'Main work'),
    row('refs/remotes/origin/main', main, 'commit', '', '', '', ' ', '', '1767225780', 'Main work'),
    row('refs/remotes/team/x/feature/a', other, 'commit', '', '', '', ' ', '', '1767225100', 'Work'),
    row('refs/tags/v1', main, 'commit', '', '', '', ' ', '', '1767225780', 'Main work'),
    row('refs/tags/v2', tagObject, 'tag', main, '', '', ' ', '', '1767226620', 'Release two'),
  ].join(''),
  remote: 'origin\tC:/work/remote.git (fetch)\norigin\tC:/work/remote.git (push)\nteam/x\thttps://example.com/x.git (fetch)\nteam/x\thttps://example.com/x.git (push)\n',
  stash: row(other, `${main} ${tagObject}`, '1767226980', 'On main: Stash 2') + row(tagObject, main, '1767226920', 'On main: Stash 1'),
  worktree: 'worktree C:/work/repo\0HEAD ' + main + '\0branch refs/heads/main\0\0worktree C:/work/repo-wt\0HEAD ' + other + '\0branch refs/heads/feature/wt\0\0worktree C:/work/gone\0HEAD ' + other + '\0detached\0prunable gitdir file points to non-existent location\0\0',
  submodule: ` ${main} libs/ok (v1)\n+${other} libs/changed (heads/main)\n-${other} libs/off\nU${'0'.repeat(40)} libs/conflict\n`,
};

const read = async (request: GitRead) => ({ ok: true, stdout: outputs[request.args[0] ?? ''] ?? '' });

test('the refs read gives the upstream state, a gone upstream, a branch of another worktree, an annotated tag at its commit, and the stashes and worktrees', async () => {
  const refs = await readRefs(read, folder);
  expect(refs?.branches).toEqual([
    { name: 'main', sha: main, upstream: 'origin/main', ahead: 2, behind: 1, gone: false, head: true, worktree: null, time: 1767225780000 },
    { name: 'old', sha: other, upstream: 'origin/old', ahead: 0, behind: 0, gone: true, head: false, worktree: null, time: 1767225000000 },
    { name: 'feature/wt', sha: other, upstream: null, ahead: 0, behind: 0, gone: false, head: false, worktree: 'C:\\work\\repo-wt', time: 1767225100000 },
  ]);
  expect(refs?.remotes).toEqual([
    { name: 'origin', url: 'C:/work/remote.git', branches: [{ name: 'main', sha: main, time: 1767225780000 }] },
    { name: 'team/x', url: 'https://example.com/x.git', branches: [{ name: 'feature/a', sha: other, time: 1767225100000 }] },
  ]);
  expect(refs?.tags).toEqual([
    { name: 'v1', sha: main, annotated: false, time: 1767225780000, subject: null },
    { name: 'v2', sha: main, annotated: true, time: 1767226620000, subject: 'Release two' },
  ]);
  expect(refs?.stashes.map((stash) => [stash.index, stash.base, stash.message])).toEqual([
    [0, main, 'On main: Stash 2'],
    [1, main, 'On main: Stash 1'],
  ]);
  expect(refs?.worktrees).toEqual([
    { path: 'C:\\work\\repo', branch: 'main', sha: main, main: true, missing: false },
    { path: 'C:\\work\\repo-wt', branch: 'feature/wt', sha: other, main: false, missing: false },
    { path: 'C:\\work\\gone', branch: null, sha: other, main: false, missing: true },
  ]);
});

test('each submodule has its state', () => {
  expect(parseSubmodules(outputs.submodule ?? '')).toEqual([
    { path: 'libs/ok', sha: main, state: 'ok' },
    { path: 'libs/changed', sha: other, state: 'changed' },
    { path: 'libs/off', sha: other, state: 'off' },
    { path: 'libs/conflict', sha: null, state: 'conflict' },
  ]);
});

test('a failed refs read gives null, and a failed side read gives an empty list', async () => {
  expect(await readRefs(async () => ({ ok: false }), folder)).toBeNull();
  const refs = await readRefs(async (request) => (request.args[0] === 'for-each-ref' ? { ok: true, stdout: '' } : { ok: false }), folder);
  expect(refs).toEqual({ branches: [], remotes: [], tags: [], stashes: [], worktrees: [] });
});

test('the branches do not wait for the slow read of the submodules, and a Repo with no submodule never starts it', async () => {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-refs-'));
  try {
    let answer = (_output: string): void => {};
    const asked: string[] = [];
    const slowRead = (request: GitRead) => {
      asked.push(request.args[0] ?? '');
      if (request.args[0] !== 'submodule') return read(request);
      return new Promise((resolve) => (answer = (stdout) => resolve({ ok: true, stdout })));
    };
    const changed = vi.fn();
    const refs = createRefs({ api: { changed, core: { repos: { read: slowRead } } }, repos: { pathOf: () => top }, refresh: { versionsOf: () => ({ status: 0, refs: 1 }) } } as unknown as GitServer);
    expect((await refs.data.refs('repo'))?.submodules).toEqual([]);
    expect(asked).not.toContain('submodule');
    fs.writeFileSync(path.join(top, '.gitmodules'), '');
    await refs.load('repo');
    expect((await refs.data.refs('repo'))?.branches[0]?.name).toBe('main');
    await vi.waitFor(() => expect(asked).toContain('submodule'));
    expect(changed).not.toHaveBeenCalled();
    answer(` ${main} libs/ok (v1)\n`);
    await vi.waitFor(() => expect(changed).toHaveBeenCalledWith('refs', 'repo'));
    expect((await refs.data.refs('repo'))?.submodules).toEqual([{ path: 'libs/ok', sha: main, state: 'ok' }]);
  } finally {
    fs.rmSync(top, { recursive: true, force: true });
  }
});

test('the branches of a new refs version show at once, also right after a read of the submodules that found no change', async () => {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-refs-'));
  try {
    fs.writeFileSync(path.join(top, '.gitmodules'), '');
    let version = 1;
    let tip = main;
    let states = 0;
    const count = async (request: GitRead) => {
      if (request.args[0] === 'submodule') states += 1;
      return { ok: true, stdout: request.args[0] === 'for-each-ref' ? row('refs/heads/main', tip, 'commit', '', '', '', '*', folder, '1767225780', 'Main work') : request.args[0] === 'submodule' ? ` ${main} libs/ok (v1)\n` : '' };
    };
    const refs = createRefs({ api: { changed: vi.fn(), core: { repos: { read: count } } }, repos: { pathOf: () => top }, refresh: { versionsOf: () => ({ status: 0, refs: version }) } } as unknown as GitServer);
    for (const next of [other, main, other]) {
      const before = states;
      version += 1;
      tip = next;
      expect((await refs.data.refs('repo'))?.branches[0]?.sha).toBe(next);
      await vi.waitFor(() => expect(states).toBe(before + 1));
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  } finally {
    fs.rmSync(top, { recursive: true, force: true });
  }
});

test('a refs read for a new refs version does not take the result of a read that started before the refs changed', async () => {
  let version = 1;
  let tip = main;
  let open = (): void => {};
  const opened = new Promise<void>((resolve) => (open = resolve));
  const slowRead = async (request: GitRead) => {
    const sha = tip;
    if (request.args[0] !== 'for-each-ref') return { ok: true, stdout: '' };
    await opened;
    return { ok: true, stdout: row('refs/heads/main', sha, 'commit', '', '', '', '*', folder, '1767225780', 'Main work') };
  };
  const refs = createRefs({ api: { core: { repos: { read: slowRead } } }, repos: { pathOf: () => folder }, refresh: { versionsOf: () => ({ status: 0, refs: version }) } } as unknown as GitServer);
  const first = refs.data.refs('repo');
  tip = other;
  version = 2;
  const second = refs.data.refs('repo');
  open();
  expect((await first)?.branches[0]?.sha).toBe(main);
  expect((await second)?.branches[0]?.sha).toBe(other);
  expect((await refs.data.refs('repo'))?.branches[0]?.sha).toBe(other);
});

test('the URL of a remote of a partial clone is read, though git adds its filter after (fetch)', () => {
  const urls = parseRemoteUrls(['origin\thttps://github.com/me/game.git (fetch) [blob:none]', 'origin\thttps://github.com/me/game.git (push)', 'disk\tC:\\remotes\\game.git (fetch)'].join('\n'));
  expect([...urls]).toEqual([
    ['origin', 'https://github.com/me/game.git'],
    ['disk', 'C:\\remotes\\game.git'],
  ]);
});
