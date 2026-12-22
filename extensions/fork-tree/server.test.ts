import { expect, test, vi } from 'vitest';
import type { CoreServices, ExtensionStore, ListedSession, SessionLink, SessionModel, TranscriptLine } from '@harness/extension-api';
import definition from './server.ts';

const noStore: ExtensionStore = { run: async () => {}, all: async () => [] };

const session = (sessionId: string, link: SessionLink | null, fields: Partial<ListedSession> = {}): ListedSession => ({
  sessionId,
  file: `C:/claude/projects/P/${sessionId}.jsonl`,
  name: `${sessionId} name`,
  project: { path: 'P:/motor', name: 'motor', folderGone: false },
  folder: 'P:/motor',
  worktree: null,
  origin: 'cli',
  device: null,
  created: 1,
  lastActivity: 2,
  length: 4,
  link,
  ...fields,
});

const line = (uuid: string, parent: string | null, kind: TranscriptLine['kind'], content: TranscriptLine['content']): TranscriptLine => ({ uuid, parent, type: kind === 'prompt' ? 'user' : 'assistant', kind, sidePath: false, content });

const sourceModel = { lines: [line('p1', null, 'prompt', 'First made-up question'), line('r1', 'p1', 'reply', [{ type: 'text', text: 'An answer' }]), line('p2', 'r1', 'prompt', [{ type: 'text', text: 'Second made-up question' }]), line('r2', 'p2', 'reply', 'Two')] } as unknown as SessionModel;

function setup(sessions: ListedSession[]) {
  const reads: string[] = [];
  const stored = new Map<string, unknown>();
  const core = {
    sessions: { list: () => sessions, subscribe: () => () => {} },
    transcripts: { readSession: async (file: string) => (reads.push(file), sourceModel) },
    pageStates: { get: async (page: string) => stored.get(page) ?? null, set: async (page: string, state: unknown) => void stored.set(page, state) },
  } as unknown as CoreServices;
  return { core, reads };
}

test('the rows give each link with the Prompt of its fork point, and a missing source or parent as deleted', async () => {
  const { core, reads } = setup([
    session('source', null),
    session('fork', { kind: 'fork', source: 'source', forkPoint: 'r1' }),
    session('fork-of-fork', { kind: 'fork', source: 'fork', forkPoint: 'p2' }),
    session('child', { kind: 'child', parent: 'source' }),
    session('orphan', { kind: 'fork', source: 'gone', forkPoint: 'x' }),
    session('lost-child', { kind: 'child', parent: 'gone-parent' }),
    session('app-fork', { kind: 'fork', source: 'source', forkPoint: null }),
    session('imported', { kind: 'child', parent: 'far' }, { imported: { at: 1, file: 'far.zip', resumeFailed: null, engineVersion: null } }),
  ]);
  const half = await definition.setup({ name: 'fork-tree', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed: () => {} });
  const rows = await half.data.rows();
  expect(rows.map((row) => [row.sessionId, row.link])).toEqual([
    ['source', null],
    ['fork', { kind: 'fork', source: 'source', point: 'First made-up question', missing: null }],
    ['fork-of-fork', { kind: 'fork', source: 'fork', point: 'Second made-up question', missing: null }],
    ['child', { kind: 'child', parent: 'source', missing: null }],
    ['orphan', { kind: 'fork', source: 'gone', point: null, missing: 'deleted' }],
    ['lost-child', { kind: 'child', parent: 'gone-parent', missing: 'deleted' }],
    ['app-fork', { kind: 'fork', source: 'source', point: null, missing: null }],
    ['imported', { kind: 'child', parent: 'far', missing: 'not-here' }],
  ]);
  expect(rows[0]).toEqual({ sessionId: 'source', name: 'source name', project: { path: 'P:/motor', name: 'motor' }, lastActivity: 2, link: null });
  await half.data.rows();
  expect(reads).toEqual(['C:/claude/projects/P/source.jsonl', 'C:/claude/projects/P/fork.jsonl']);
});

test('a source that cannot be read costs only its fork point, and the tree changes also while the Sessions work', async () => {
  vi.useFakeTimers();
  try {
    const { core } = setup([session('source', null), session('fork', { kind: 'fork', source: 'source', forkPoint: 'r1' })]);
    let tell: () => void = () => {};
    const busy = { ...core, sessions: { ...core.sessions, subscribe: (listener: () => void) => ((tell = listener), () => {}) }, transcripts: { ...core.transcripts, readSession: async () => Promise.reject(new Error('no file')) } } as unknown as CoreServices;
    const changed = vi.fn();
    const half = await definition.setup({ name: 'fork-tree', core: busy, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed });
    expect((await half.data.rows()).map((row) => row.link)).toEqual([null, { kind: 'fork', source: 'source', point: null, missing: null }]);
    for (let at = 0; at < 30; at++) {
      tell();
      vi.advanceTimersByTime(100);
    }
    expect(changed.mock.calls.length).toBeGreaterThanOrEqual(2);
  } finally {
    vi.useRealTimers();
  }
});

test('the side store keeps the last filters', async () => {
  const { core } = setup([]);
  const changed = vi.fn();
  const half = await definition.setup({ name: 'fork-tree', core, store: noStore, settings: { get: () => undefined as never, subscribe: () => () => {} }, changed });
  expect(await half.data.last()).toBeNull();
  const filters = { all: true, offProjects: ['P:/motor'], noProjects: false, date: { range: '7d' as const, from: null, to: null } };
  await half.actions.remember(filters);
  expect(await half.data.last()).toEqual(filters);
  expect(changed).toHaveBeenCalledWith('last');
});
