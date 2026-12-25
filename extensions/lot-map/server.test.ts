import { afterEach, expect, test, vi } from 'vitest';
import type { ServerApi } from '@harness/extension-api';
import { agentLines, laterLines, mainLines } from './fixture.ts';
import type { shared } from './shared.ts';
import definition from './server.ts';

afterEach(() => vi.useRealTimers());

function setup() {
  const listeners: Record<string, (event: never) => void> = {};
  const on = (name: string) => (listener: (event: never) => void) => ((listeners[name] = listener), () => {});
  let state: Record<string, unknown> = { state: 'running', tasks: false };
  const changed = vi.fn();
  const readSession = vi.fn(async () => ({ lines: mainLines.slice(0, 2), subagents: [] }));
  const core = {
    transcripts: { readSession, subscribe: on('transcripts') },
    context: { get: async () => ({ percent: 71, modelName: 'Opus 5.5', effort: 'max' }), subscribe: on('context') },
    states: { state: () => state, subscribe: on('states') },
    sessions: { get: (sessionId: string) => (sessionId.startsWith('s') ? { file: `C:\\claude\\${sessionId}.jsonl` } : undefined), subscribe: on('sessions') },
  };
  const api = { name: 'lot-map', core, changed } as unknown as ServerApi<typeof shared>;
  const emit = (name: string, event: unknown) => listeners[name]?.(event as never);
  const lines = (sessionId: string, list: unknown[], agentId?: string) =>
    emit('transcripts', { type: 'lines', file: { path: 'x', kind: agentId === undefined ? 'transcript' : 'subagent', projectFolder: 'p', sessionId, ...(agentId === undefined ? {} : { agentId }) }, from: 0, to: 1, lines: list, customTitles: [], aiTitles: [], queue: [] });
  const idle = (background = false): void => {
    state = { state: 'idle', tasks: background };
  };
  const cut = (): void => {
    state = { state: 'needs-you', needs: { kind: 'cut-off', detail: null }, tasks: false };
    emit('states', { type: 'session-state', sessionId: 's1', state });
  };
  return { api, changed, readSession, emit, lines, idle, cut };
}

test('the board comes from the transcript with the context percent, the model name, and the effort, and line events of the Session update it with at most one change in a moment', async () => {
  vi.useFakeTimers();
  const { api, changed, lines, emit } = setup();
  const half = await definition.setup(api);
  const first = await half.data.board('s1');
  expect([first?.context, first?.modelName, first?.effort]).toEqual([71, 'Opus 5.5', 'max']);
  expect(first?.entries.map((entry) => [entry.id, entry.status])).toEqual([
    ['p1:you', 'ok'],
    ['p1:model', 'ok'],
    ['t-read', 'run'],
    ['t-bash', 'run'],
    ['t-web', 'run'],
  ]);

  lines('s1', mainLines.slice(1, 6));
  lines('s1', agentLines.slice(0, 2), 'k1');
  lines('other', laterLines);
  expect(changed).not.toHaveBeenCalled();
  vi.advanceTimersByTime(300);
  expect(changed.mock.calls).toEqual([['board', 's1']]);

  const next = await half.data.board('s1');
  expect(next?.agents).toEqual(['k1']);
  expect(next?.entries.filter((entry) => entry.id === 't-read')).toHaveLength(1);
  expect(next?.entries.find((entry) => entry.id === 't-grep')).toMatchObject({ from: 'agents', status: 'run' });
  expect(await half.data.board('unknown')).toBeNull();
  emit('sessions', { type: 'session-added', session: { sessionId: 'unknown' } });
  expect(changed).toHaveBeenLastCalledWith('board', 'unknown');
});

test('a subagent that works in the background after the Turn keeps its running calls and its place in the crew, until no background task runs', async () => {
  const { api, lines, idle } = setup();
  const half = await definition.setup(api);
  await half.data.board('s1');
  lines('s1', agentLines.slice(0, 2), 'k1');
  const running = async (): Promise<string[]> => (await half.data.board('s1'))?.entries.filter((entry) => entry.status === 'run').map((entry) => entry.id) ?? [];

  idle(true);
  expect(await running()).toEqual(['t-grep']);
  expect((await half.data.board('s1'))?.agents).toEqual(['k1']);

  idle();
  expect(await running()).toEqual([]);
  expect((await half.data.board('s1'))?.agents).toEqual([]);
});

test('an idle Session settles its running calls, and at most 8 boards stay in memory', async () => {
  const { api, readSession, idle } = setup();
  const half = await definition.setup(api);
  expect((await half.data.board('s1'))?.entries.filter((entry) => entry.status === 'run')).toHaveLength(3);
  idle();
  expect((await half.data.board('s1'))?.entries.filter((entry) => entry.status === 'run')).toEqual([]);

  for (let index = 2; index <= 9; index++) await half.data.board(`s${index}`);
  expect(readSession).toHaveBeenCalledTimes(9);
  await half.data.board('s9');
  await half.data.board('s1');
  expect(readSession).toHaveBeenCalledTimes(10);
});

test('a Turn that the end of its program cut runs no call any more, while the Session waits for Continue', async () => {
  vi.useFakeTimers();
  const { api, changed, cut } = setup();
  const half = await definition.setup(api);
  expect((await half.data.board('s1'))?.entries.filter((entry) => entry.status === 'run')).toHaveLength(3);

  cut();
  vi.advanceTimersByTime(300);
  expect(changed).toHaveBeenLastCalledWith('board', 's1');
  expect((await half.data.board('s1'))?.entries.filter((entry) => entry.status === 'run')).toEqual([]);
});
