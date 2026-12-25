import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterEach, expect, test, vi } from 'vitest';
import type { ExtensionStore, ServerApi, TranscriptLine } from '@harness/extension-api';
import type { shared } from './shared.ts';
import definition, { tables } from './server.ts';

afterEach(() => vi.useRealTimers());

const t = (second: number): number => Date.UTC(2026, 10, 1, 10, 0, second);
const line = (uuid: string, second: number, fields: Partial<TranscriptLine>): TranscriptLine => ({ uuid, parent: null, type: 'user', kind: 'prompt', timestamp: new Date(t(second)).toISOString(), sidePath: false, ...fields });

function memoryStore(): ExtensionStore {
  const db = new DatabaseSync(':memory:');
  for (const step of tables) db.exec(step);
  return {
    run: async (sql, params = []) => {
      db.prepare(sql).run(...(params as SQLInputValue[]));
    },
    all: async <T>(sql: string, params: readonly unknown[] = []) => db.prepare(sql).all(...(params as SQLInputValue[])) as T[],
  };
}

function setup() {
  const listeners: Record<string, (event: never) => void> = {};
  const on = (name: string) => (listener: (event: never) => void) => ((listeners[name] = listener), () => {});
  let state: Record<string, unknown> = { state: 'idle' };
  const changed = vi.fn();
  const lines = [line('p1', 0, { content: 'Fix it.' }), line('a1', 3, { type: 'assistant', kind: 'reply', messageId: 'm1', content: [{ type: 'text', text: 'Done.' }], stopReason: 'end_turn' })];
  const core = {
    transcripts: { readSession: async () => ({ lines, subagents: [] }), subscribe: on('transcripts') },
    states: { state: () => state, subscribe: on('states') },
    sessions: { get: () => ({ file: 'C:\\claude\\s1.jsonl' }), subscribe: on('sessions') },
    liveEvents: { subscribe: on('live') },
    output: { subscribe: on('output') },
  };
  const api = { name: 'flame-chart', core, store: memoryStore(), changed } as unknown as ServerApi<typeof shared>;
  const emit = (name: string, event: unknown) => listeners[name]?.(event as never);
  const run = (next: Record<string, unknown> = { state: 'running' }) => {
    state = next;
    emit('states', { type: 'session-state', sessionId: 's1', state });
  };
  return { api, changed, emit, run };
}

test('a Prompt sent in the Harness shows its new Turn at once, before its transcript line, and the Turn waits for the model until the model shows work, not at the start of its message', async () => {
  vi.useFakeTimers();
  const { api, changed, emit, run } = setup();
  const half = await definition.setup(api);
  expect(await half.data.turn('s1')).toMatchObject({ count: 1, turn: { index: 1, running: false } });

  run();
  emit('live', { type: 'prompt', sessionId: 's1', at: t(10), text: 'Next.' });
  vi.advanceTimersByTime(400);
  expect(changed).toHaveBeenCalledWith('turn', 's1');
  const sent = await half.data.turn('s1');
  expect(sent).toMatchObject({ count: 2, turn: { index: 2, running: true, startedAt: t(10) } });
  expect(sent?.turn?.bars.map((bar) => [bar.lane, bar.status])).toEqual([['wait', 'run']]);

  emit('transcripts', { type: 'lines', file: { path: 'x', kind: 'transcript', projectFolder: 'p', sessionId: 's1' }, from: 0, to: 1, lines: [line('p2', 10.2, { content: 'Next.' })], customTitles: [], aiTitles: [], queue: [] });
  emit('output', { kind: 'message', sessionId: 's1', at: t(14) });
  emit('output', { kind: 'thinking', open: true, sessionId: 's1', at: t(14) });
  const silent = await half.data.turn('s1');
  expect(silent?.turn?.bars.map((bar) => [bar.lane, bar.startedAt, bar.endedAt ?? null, bar.status])).toEqual([['wait', t(10), null, 'run']]);

  emit('output', { kind: 'estimate', tokens: 50, sessionId: 's1', at: t(74) });
  const answered = await half.data.turn('s1');
  expect(answered).toMatchObject({ count: 2, turn: { index: 2, running: true, startedAt: t(10) } });
  expect(answered?.turn?.bars.map((bar) => [bar.lane, bar.startedAt, bar.endedAt ?? null, bar.status])).toEqual([
    ['wait', t(10), t(74), 'ok'],
    ['model', t(74), null, 'run'],
  ]);
});

test('a Turn that the end of its program cut ends at its last line, while the Session waits for Continue', async () => {
  vi.useFakeTimers();
  const { api, changed, emit, run } = setup();
  const half = await definition.setup(api);
  run();
  await half.data.turn('s1');
  const lines = [line('p2', 10, { content: 'Next.' }), line('a2', 12, { type: 'assistant', kind: 'reply', messageId: 'm2', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm test' } }], stopReason: 'tool_use' })];
  emit('transcripts', { type: 'lines', file: { path: 'x', kind: 'transcript', projectFolder: 'p', sessionId: 's1' }, from: 0, to: 1, lines, customTitles: [], aiTitles: [], queue: [] });
  expect(await half.data.turn('s1')).toMatchObject({ turn: { index: 2, running: true } });

  vi.advanceTimersByTime(400);
  changed.mockClear();
  run({ state: 'needs-you', needs: { kind: 'cut-off', detail: null }, tasks: false });
  vi.advanceTimersByTime(400);
  expect(changed).toHaveBeenCalledWith('turn', 's1');
  const cut = await half.data.turn('s1');
  expect(cut).toMatchObject({ turn: { index: 2, running: false, endedAt: t(12) } });
  expect(cut?.turn?.bars.some((bar) => bar.status === 'run')).toBe(false);
});
