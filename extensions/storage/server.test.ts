import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, vi } from 'vitest';
import type { CoreServices, ExtensionStore, FolderWalk, ListedSession } from '@harness/extension-api';
import { startDelayMs } from './disk.ts';
import definition from './server.ts';

const noStore: ExtensionStore = { run: async () => {}, all: async () => [] };

test('the list gives each Session its size, Marks, and the reason the Storage rules leave it out, and the Delete asks the core with the Storage rules', async () => {
  const session = (sessionId: string): ListedSession => ({ sessionId, file: `${sessionId}.jsonl`, name: sessionId, project: { path: 'P:/motor', name: 'motor', folderGone: false }, folder: null, worktree: null, origin: 'cli', device: null, created: null, lastActivity: 1, length: 2, link: null });
  const asked: unknown[] = [];
  const core = {
    sessions: { list: () => [session('a'), session('b')], subscribe: () => () => {} },
    states: { subscribe: () => () => {} },
    marks: { all: () => ({ sessions: { a: { pinned: false, unimportant: false, archived: true } }, projects: { 'P:/motor': { pinned: false, unimportant: true } } }) },
    deletes: {
      plan: async (ids: string[], options: unknown) => (asked.push(['plan', ids, options]), { sessions: ids.map((id) => ({ sessionId: id, name: id, refused: id === 'b' ? 'It is pinned' : null, warnings: [], files: [], size: id === 'a' ? 300 : 0 })), count: 1, size: 300 }),
      run: async (ids: string[], options: unknown) => (asked.push(['run', ids, options]), { moved: ids, kept: [], size: 300 }),
    },
    pageStates: { get: async () => null, set: async () => {} },
  } as unknown as CoreServices;
  const half = await definition.setup({ name: 'storage', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed: () => {} });
  expect(await half.actions.list({})).toEqual([
    { sessionId: 'a', name: 'a', project: { path: 'P:/motor', name: 'motor', folderGone: false }, origin: 'cli', lastActivity: 1, created: null, size: 300, archived: true, unimportant: true, leftOut: null },
    { sessionId: 'b', name: 'b', project: { path: 'P:/motor', name: 'motor', folderGone: false }, origin: 'cli', lastActivity: 1, created: null, size: 0, archived: false, unimportant: true, leftOut: 'It is pinned' },
  ]);
  await half.actions.run({ sessionIds: ['a'] });
  expect(asked).toEqual([
    ['plan', ['a', 'b'], { storage: true }],
    ['run', ['a'], { storage: true }],
  ]);
});

test('when a source Session leaves the list after a Delete, the Storage page measures its Forks again', async () => {
  const fork = (sessionId: string, source: string | null): ListedSession => ({ sessionId, file: `${sessionId}.jsonl`, name: sessionId, project: { path: 'P:/motor', name: 'motor', folderGone: false }, folder: null, worktree: null, origin: 'cli', device: null, created: null, lastActivity: 1, length: 2, link: source === null ? null : { kind: 'fork', source, forkPoint: null } });
  let listed = [fork('src', null), fork('f1', 'src')];
  const sizes: Record<string, number> = { src: 500, f1: 100 };
  let listener: ((event: { type: string; sessionId?: string; session?: ListedSession }) => void) | undefined;
  const core = {
    sessions: { list: () => listed, subscribe: (next: typeof listener) => ((listener = next), () => {}) },
    states: { subscribe: () => () => {} },
    sessionFiles: { list: async (sessionId: string) => ({ files: [], size: sizes[sessionId] ?? 0 }) },
    worktrees: { folders: async () => [], made: async () => [] },
    pageStates: { get: async () => null, set: async () => {} },
  } as unknown as CoreServices;
  const half = await definition.setup({ name: 'storage', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed: () => {} });
  await half.data.disk();
  await vi.waitFor(async () => expect((await half.data.disk()).sessionsRead).toBe(true));
  expect((await half.data.disk()).projects[0]?.sessionSize).toBe(600);
  sizes.f1 = 400;
  listed = [fork('f1', 'src')];
  listener?.({ type: 'session-removed', sessionId: 'src' });
  await vi.waitFor(async () => expect((await half.data.disk()).projects[0]?.sessionSize).toBe(400));
});

test('the Storage page walks through the folder size helper: the first daily walk at low priority after the start delay, and a Refresh at normal priority', async () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'storage-walk-'));
  const listed: ListedSession = { sessionId: 's', file: 's.jsonl', name: 's', project: { path: project, name: 'p', folderGone: false }, folder: null, worktree: null, origin: 'cli', device: null, created: null, lastActivity: 1, length: 2, link: null };
  const walks: FolderWalk[] = [];
  const core = {
    sessions: { list: () => [listed], subscribe: () => () => {} },
    states: { subscribe: () => () => {} },
    worktrees: { folders: async () => [], made: async () => [] },
    folderSizes: { walk: async (walk: FolderWalk) => (walks.push(walk), [{ path: project, size: 42 }]) },
  } as unknown as CoreServices;
  vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'Date'] });
  try {
    const half = await definition.setup({ name: 'storage', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed: () => {} });
    await vi.advanceTimersByTimeAsync(startDelayMs - 60_000);
    expect(walks).toEqual([]);
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(walks).toEqual([{ walks: [project], skips: [path.join(project, '.git'), path.join(project, '.claude', 'worktrees')], folders: [project], background: true }]);
    await half.actions.refresh({});
    await vi.advanceTimersByTimeAsync(0);
    expect(walks.map((walk) => walk.background)).toEqual([true, false]);
  } finally {
    vi.useRealTimers();
    fs.rmSync(project, { recursive: true, force: true });
  }
});
