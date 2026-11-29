import { expect, test, vi } from 'vitest';
import type { GitReadResult } from '@harness/extension-api';
import type { GitServer } from '../server.ts';
import { avatarUrl, createGitHub, ghOff, githubSlug, parseNotices, parsePulls } from './github.ts';
import { parseForkWorkspaces } from './workspaces.ts';

function fakeGit(gh: (args: string[]) => GitReadResult, avatars = false) {
  const reads: string[][] = [];
  const changed = vi.fn();
  const git = {
    api: {
      core: {
        programs: { read: async ({ args }: { args: string[] }) => (reads.push(args), gh(args)) },
        repos: { read: async () => ({ ok: true, stdout: 'remote.origin.url git@github.com:me/demo.git\n', cut: false }) },
      },
      settings: { get: (name: string) => (name === 'avatarsFromWeb' ? avatars : undefined) },
      changed,
    },
    repos: { pathOf: () => 'C:\\work\\demo' },
  } as unknown as GitServer;
  return { part: createGitHub(git), reads, changed };
}

test('a gh that is not installed or not signed in gives one clear line, and no GitHub row', async () => {
  for (const [stderr, code, line] of [
    ['spawn gh ENOENT', null, 'not installed'],
    ['To get started with GitHub CLI, please run:  gh auth login', 4, 'not signed in'],
  ] as const) {
    const { part, changed } = fakeGit(() => ({ ok: false, reason: 'failed', code, stderr }));
    expect(part.data.github('c:\\work\\demo')).toBeNull();
    await vi.waitFor(() => expect(changed).toHaveBeenCalledWith('github', 'c:\\work\\demo'));
    const value = await part.data.github('c:\\work\\demo');
    expect(value).toMatchObject({ on: false, pulls: [], issues: [] });
    expect(value?.off).toContain(line);
    expect((await part.actions.githubRepos({})).off).toContain(line);
  }
});

test('the pull requests read through gh with the repository of the remote, with their state', async () => {
  const pulls = JSON.stringify([
    { number: 7, title: 'Add it', author: { login: 'ann' }, assignees: [{ login: 'bob' }], headRefName: 'feature/it', url: 'https://github.com/me/demo/pull/7', state: 'OPEN', isDraft: true },
    { number: 6, title: 'Old', author: { login: 'bob' }, assignees: [], headRefName: 'old', url: 'u', state: 'MERGED', isDraft: false },
  ]);
  const { part, reads, changed } = fakeGit((args) => ({ ok: true, stdout: args[0] === 'pr' ? pulls : '[]', cut: false }));
  part.data.github('c:\\work\\demo');
  await vi.waitFor(() => expect(changed).toHaveBeenCalled());
  expect(await part.data.github('c:\\work\\demo')).toMatchObject({ on: true, off: null, pulls: [{ number: 7, assignee: 'bob', branch: 'feature/it', state: 'draft' }, { number: 6, assignee: null, state: 'merged' }] });
  expect(reads[0]?.slice(0, 4)).toEqual(['pr', 'list', '-R', 'me/demo']);
  expect(parsePulls('[]')).toEqual([]);
});

test('the slug of the remote prefers origin, and a host that is not GitHub gives none', () => {
  expect(githubSlug('remote.fork.url https://github.com/other/demo\nremote.origin.url https://github.com/me/demo.git')).toBe('me/demo');
  expect(githubSlug('remote.origin.url https://gitlab.com/me/demo.git')).toBeNull();
  expect(ghOff({ ok: false, reason: 'timeout', code: null, stderr: '' })).toContain('30 s');
});

test('a notification gets the web link of its pull request', () => {
  const [row] = parseNotices(JSON.stringify([{ id: '1', unread: true, updated_at: '2026-11-14T10:00:00Z', subject: { title: 'Fix', type: 'PullRequest', url: 'https://api.github.com/repos/me/demo/pulls/7' }, repository: { full_name: 'me/demo', html_url: 'https://github.com/me/demo' } }]));
  expect(row).toMatchObject({ url: 'https://github.com/me/demo/pull/7', repo: 'me/demo', unread: true });
});

test('with avatarsFromWeb off, which is the default, the avatar sends no request', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch');
  const { part } = fakeGit(() => ({ ok: false, reason: 'failed', code: null, stderr: '' }));
  expect(await part.actions.avatar({ email: 'ann@example.com' })).toEqual({ url: null });
  expect(fetch).not.toHaveBeenCalled();
  fetch.mockRestore();
  expect(avatarUrl('ann@example.com', false)).toBeNull();
  expect(avatarUrl('12+ann@users.noreply.github.com', true)).toBe('https://avatars.githubusercontent.com/u/12?s=64&v=4');
});

test('the workspaces of the Fork app come over with their Repos and the active one', () => {
  const text = JSON.stringify({ Workspaces: { All: [{ Name: 'Home', Repositories: [], ActiveRepository: null }, { Name: 'Work', Repositories: ['C:\\a\\one', 'C:\\a\\one\\', 'relative'], ActiveRepository: 'C:\\a\\one' }], ActiveWorkspace: 'Work' } });
  expect(parseForkWorkspaces(text)).toEqual({ rows: [{ name: 'Home', repos: [], active: null }, { name: 'Work', repos: ['C:\\a\\one'], active: 'C:\\a\\one' }], active: 'Work' });
  expect(parseForkWorkspaces('{')).toEqual({ rows: [], active: null });
});
