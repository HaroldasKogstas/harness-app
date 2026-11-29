import { afterEach, expect, test, vi } from 'vitest';
import type { ServerApi, TranscriptEvent } from '@harness/extension-api';
import type { shared } from './shared.ts';
import { DatabaseSync } from 'node:sqlite';
import definition, { tables } from './server.ts';

afterEach(() => vi.useRealTimers());

function setup() {
  let onLines: (event: TranscriptEvent) => void = () => {};
  let onGit: () => void = () => {};
  let onSessions: (event: unknown) => void = () => {};
  const changed = vi.fn();
  const diff = vi.fn(async (_folder: string, kind: string) => (kind === 'branch' ? null : []));
  const core = {
    changes: { of: vi.fn(async () => ({ session: [], turns: [] })) },
    git: { diff, watch: vi.fn((_folder: string, listener: () => void) => ((onGit = listener), () => {})) },
    sessions: { get: (sessionId: string) => (sessionId === 's1' ? { folder: 'C:\\work\\demo' } : undefined), subscribe: (listener: (event: unknown) => void) => ((onSessions = listener), () => {}) },
    transcripts: { subscribe: (listener: (event: TranscriptEvent) => void) => ((onLines = listener), () => {}) },
  };
  const db = new DatabaseSync(':memory:');
  for (const table of tables) db.exec(table);
  const store = { run: async (sql: string, params: never[] = []) => void db.prepare(sql).run(...params), all: async (sql: string, params: never[] = []) => db.prepare(sql).all(...params) };
  const api = { name: 'diff-review', core, store, changed } as unknown as ServerApi<typeof shared>;
  return { api, changed, diff, lines: (sessionId: string) => onLines({ type: 'lines', file: { path: 'x', kind: 'transcript', projectFolder: 'p', sessionId }, from: 0, to: 1, lines: [], customTitles: [], aiTitles: [], queue: [] }), gitChanged: () => onGit(), sessionChanged: (folder: string) => onSessions({ type: 'session-changed', session: { sessionId: 's1', folder, worktree: null } }) };
}

test('new lines of a transcript read the diffs and the counts of its Session again, once for a burst of lines', async () => {
  vi.useFakeTimers();
  const { api, changed, lines } = setup();
  await definition.setup(api);
  lines('s1');
  lines('s1');
  vi.advanceTimersByTime(300);
  expect(changed.mock.calls).toEqual([
    ['diffs', 's1'],
    ['counts', 's1'],
  ]);
});

test('the git diffs come from the folder of the Session, a file event reads them again, and a folder with no git gives none', async () => {
  const { api, changed, diff, gitChanged } = setup();
  const half = await definition.setup(api);
  expect(await half.data.git('s1')).toEqual({ uncommitted: [], branch: null });
  expect(diff.mock.calls).toEqual([
    ['C:\\work\\demo', 'uncommitted'],
    ['C:\\work\\demo', 'branch'],
  ]);
  gitChanged();
  expect(changed).toHaveBeenCalledWith('git', 's1');
  expect(await half.data.git('s2')).toBeNull();
});

test('unsent comments stay in the side store in their order, an edit keeps the place, and a send removes them', async () => {
  const { api, changed } = setup();
  const half = await definition.setup(api);
  const comment = (id: string, text: string) => ({ id, path: 'a.ts', from: 1, to: 1, diff: 'T1', quote: ['x'], text });
  await half.actions.saveComment({ sessionId: 's1', comment: comment('c1', 'First.') });
  await half.actions.saveComment({ sessionId: 's1', comment: comment('c2', 'Second.') });
  await half.actions.saveComment({ sessionId: 's1', comment: comment('c1', 'First, edited.') });
  expect((await half.data.comments('s1')).map((item) => item.text)).toEqual(['First, edited.', 'Second.']);
  expect(changed).toHaveBeenCalledWith('comments', 's1');
  await half.actions.removeComments({ sessionId: 's1', ids: ['c1', 'c2'] });
  expect(await half.data.comments('s1')).toEqual([]);
});

test('session-changed events of the same folder start no git diff run, and a new folder reads the git diffs again', async () => {
  const { api, changed, diff, sessionChanged } = setup();
  const half = await definition.setup(api);
  await half.data.git('s1');
  diff.mockClear();
  for (let index = 0; index < 20; index++) sessionChanged('C:\\work\\demo');
  expect(changed).not.toHaveBeenCalledWith('git', 's1');
  expect(diff).not.toHaveBeenCalled();
  sessionChanged('C:\\work\\other');
  expect(changed).toHaveBeenCalledWith('git', 's1');
});
