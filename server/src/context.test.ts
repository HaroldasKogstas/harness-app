import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { openContext, type Context } from './context.ts';
import { migrations } from './migrations.ts';
import { openSideStore, type SideStore } from './side-store.ts';
import { readSession } from './transcript/reader.ts';

type Line = Record<string, unknown>;

let tmp: string;
let store: SideStore;
let launches: Record<string, { model: string | null; effort: string | null; fastMode: boolean; savedAt?: number | null }>;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-context-'));
  store = openSideStore(path.join(tmp, 'data'), migrations, () => {});
  launches = {};
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const fileOf = (sessionId: string): string => path.join(tmp, 'projects', 'C--work-demo', `${sessionId}.jsonl`);

function start(): Context {
  return openContext({ db: store.db, readSession, fileOf: (sessionId) => (fs.existsSync(fileOf(sessionId)) ? fileOf(sessionId) : null), launchOf: (sessionId) => launches[sessionId] ?? null });
}

function write(sessionId: string, lines: readonly Line[]): void {
  fs.mkdirSync(path.dirname(fileOf(sessionId)), { recursive: true });
  fs.appendFileSync(fileOf(sessionId), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
}

const at = (second: number): string => new Date(Date.UTC(2026, 10, 2, 12, 0, second)).toISOString();

const base = (uuid: string, parentUuid: string | null, second: number, extra: Line): Line => ({ parentUuid, isSidechain: false, uuid, timestamp: at(second), cwd: 'C:\\work\\demo', version: '2.1.316', ...extra });

const prompt = (uuid: string, parentUuid: string | null, second: number): Line => base(uuid, parentUuid, second, { type: 'user', message: { role: 'user', content: 'Made-up question.' }, promptSource: 'typed' });

const reply = (uuid: string, parentUuid: string, second: number, tokens: { input: number; write: number; read: number }, { model = 'claude-opus-5-5', effort = 'max', speed = 'standard', extra = {} }: { model?: string; effort?: string; speed?: string; extra?: Line } = {}): Line =>
  base(uuid, parentUuid, second, {
    type: 'assistant',
    effort,
    message: { model, id: `msg-${uuid}`, type: 'message', role: 'assistant', content: [{ type: 'text', text: 'Made-up answer.' }], stop_reason: 'end_turn', usage: { input_tokens: tokens.input, cache_creation_input_tokens: tokens.write, cache_read_input_tokens: tokens.read, output_tokens: 50, speed } },
    ...extra,
  });

test('the context length is input + cache writes + cache reads of the last reply on the main line, so a Subagent reply and a rewind with no new reply yet do not count', async () => {
  write('s1', [prompt('p1', null, 1), reply('r1', 'p1', 2, { input: 10, write: 1000, read: 90_000 }), prompt('p2', 'r1', 3), reply('r2', 'p2', 4, { input: 5, write: 2000, read: 91_000 })]);
  write('s1', [reply('a1', 'r2', 5, { input: 1, write: 1, read: 500_000 }, { extra: { isSidechain: true, agentId: 'made-up-agent' } })]);
  const context = start();

  expect(await context.get('s1')).toEqual({ model: 'claude-opus-5-5', modelName: 'Opus 5.5', effort: 'max', fast: false, length: 93_005, window: 1_000_000, point: null, percent: 9.3005, usable: null });

  write('s1', [prompt('p3', 'r1', 6)]);
  context.changed('s1');
  expect(await context.get('s1')).toMatchObject({ length: 91_010 });
});

test('after a compaction, the length is that of the first reply after it, and a Session with no reply has no length', async () => {
  write('s1', [prompt('p1', null, 1), reply('r1', 'p1', 2, { input: 10, write: 1000, read: 150_000 })]);
  write('s1', [base('c1', null, 3, { type: 'system', subtype: 'compact_boundary', content: 'Conversation compacted', logicalParentUuid: 'r1', compactMetadata: { trigger: 'auto', preTokens: 151_010 } })]);
  write('s1', [base('k1', 'c1', 4, { type: 'user', isCompactSummary: true, message: { role: 'user', content: 'The made-up summary.' } }), reply('r2', 'k1', 5, { input: 20, write: 8000, read: 4000 }, { speed: 'fast' })]);
  write('s2', [prompt('q1', null, 1)]);
  const context = start();

  expect(await context.get('s1')).toMatchObject({ length: 12_020, fast: true });
  expect(await context.get('s2')).toMatchObject({ model: null, length: null, percent: null, usable: null, window: 200_000 });
  expect(await context.get('missing')).toBeNull();
});

test('getContextUsage keeps the auto-compaction point for each model with its window, and the window of the Session, so a Session with no Engine and the same window also shows Usable; with auto-compaction off the point is the window', async () => {
  write('s1', [prompt('p1', null, 1), reply('r1', 'p1', 2, { input: 0, write: 0, read: 80_000 })]);
  write('s2', [prompt('q1', null, 1), reply('w1', 'q1', 2, { input: 0, write: 0, read: 40_000 })]);
  write('s3', [prompt('t1', null, 1), reply('x1', 't1', 2, { input: 0, write: 0, read: 50_000 }, { model: 'claude-sonnet-5-5' })]);
  const context = start();
  const changed = vi.fn();
  context.subscribe(changed);

  context.record('s1', { model: 'claude-opus-5-5[1m]', rawMaxTokens: 800_000, autoCompactThreshold: 160_000, isAutoCompactEnabled: true });
  context.record('s3', { model: 'claude-sonnet-5-5', rawMaxTokens: 1_000_000, isAutoCompactEnabled: false });

  expect(await context.get('s1')).toMatchObject({ window: 800_000, point: 160_000, percent: 10, usable: 50 });
  expect(await context.get('s2')).toMatchObject({ window: 1_000_000, point: null, percent: 4, usable: null });
  write('s4', [prompt('u1', null, 1), reply('y1', 'u1', 2, { input: 0, write: 0, read: 10_000 })]);
  context.record('s4', { model: 'claude-opus-5-5', rawMaxTokens: 1_000_000, autoCompactThreshold: 160_000, isAutoCompactEnabled: true });
  expect(await context.get('s2')).toMatchObject({ window: 1_000_000, point: 160_000, percent: 4, usable: 25 });
  expect(await context.get('s3')).toMatchObject({ window: 1_000_000, point: 1_000_000, usable: 5 });
  expect(changed.mock.calls).toEqual([['s1', true], ['s3', true], ['s4', true]]);
  context.record('s4', { model: 'claude-opus-5-5', rawMaxTokens: 1_000_000, autoCompactThreshold: 160_000, isAutoCompactEnabled: true });
  expect(changed.mock.calls.at(-1)).toEqual(['s4', false]);

  store.close();
  store = openSideStore(path.join(tmp, 'data'), migrations, () => {});
  expect(await start().get('s2')).toMatchObject({ point: 160_000 });
});

test('a [1m] model has a 1M window, and a Harness Session shows the model, effort, and fast mode of its Prompt row', async () => {
  write('s1', [prompt('p1', null, 1), reply('r1', 'p1', 2, { input: 0, write: 0, read: 300_000 }, { model: 'claude-sonnet-4-5[1m]', effort: 'high' })]);
  write('s2', [prompt('q1', null, 1), reply('w1', 'q1', 2, { input: 0, write: 0, read: 10_000 }, { effort: 'high' })]);
  launches.s2 = { model: 'claude-sonnet-5-5', effort: 'low', fastMode: true, savedAt: Date.parse(at(3)) };
  const context = start();

  expect(await context.get('s1')).toMatchObject({ model: 'claude-sonnet-4-5[1m]', modelName: 'Sonnet 4.5', effort: 'high', window: 1_000_000, percent: 30 });
  expect(await context.get('s2')).toMatchObject({ model: 'claude-sonnet-5-5', modelName: 'Sonnet 5.5', effort: 'low', fast: true });
  launches.s2 = { model: null, effort: null, fastMode: false, savedAt: Date.parse(at(3)) };
  expect(await context.get('s2')).toMatchObject({ model: 'claude-opus-5-5', effort: 'high', fast: false });
});

test('a stored launch older than the request of the last reply gives way to the model and the effort of that reply, as the Engine start does, and a pick while Claude writes stays', async () => {
  write('s1', [prompt('p1', null, 3), reply('r1', 'p1', 5, { input: 0, write: 0, read: 10_000 }, { model: 'claude-fable-5-2', effort: 'max' })]);
  launches.s1 = { model: 'opus', effort: 'xhigh', fastMode: false, savedAt: Date.parse(at(2)) };
  const context = start();

  expect(await context.get('s1')).toMatchObject({ model: 'claude-fable-5-2', modelName: 'Fable 5.2', effort: 'max' });
  launches.s1 = { model: 'opus', effort: 'xhigh', fastMode: false, savedAt: null };
  expect(await context.get('s1')).toMatchObject({ model: 'claude-fable-5-2', effort: 'max' });
  launches.s1 = { model: 'opus', effort: 'xhigh', fastMode: false, savedAt: Date.parse(at(4)) };
  expect(await context.get('s1')).toMatchObject({ model: 'opus', effort: 'xhigh' });
  launches.s1 = { model: 'opus', effort: 'xhigh', fastMode: false, savedAt: Date.parse(at(9)) };
  expect(await context.get('s1')).toMatchObject({ model: 'opus', effort: 'xhigh' });
});

test('with no window from an Engine, a model whose largest prompt in the Session passed its table window gets the 1M window, so the percent never passes 100, and Haiku 5.5 has 1M', async () => {
  write('s1', [prompt('p1', null, 1), reply('r1', 'p1', 2, { input: 148, write: 15_000, read: 300_000 }, { model: 'claude-haiku-4-5-20251001' }), prompt('p2', 'r1', 3), reply('r2', 'p2', 4, { input: 0, write: 0, read: 50_000 }, { model: 'claude-haiku-4-5-20251001' })]);
  write('s2', [prompt('q1', null, 1), reply('w1', 'q1', 2, { input: 0, write: 0, read: 150_000 }, { model: 'claude-haiku-4-5' })]);
  write('s3', [prompt('t1', null, 1), reply('x1', 't1', 2, { input: 148, write: 15_000, read: 300_000 }, { model: 'claude-haiku-5-5' })]);
  const context = start();

  expect(await context.get('s1')).toMatchObject({ window: 1_000_000, percent: 5 });
  expect(await context.get('s2')).toMatchObject({ window: 200_000, percent: 75 });
  expect(await context.get('s3')).toMatchObject({ window: 1_000_000, percent: 31.5148 });
});

test('a window that an older build stored with no point of its own, smaller than a prompt of the Session, and an auto-compaction point of another window or with no window, come from an older Engine and do not count; a window that the Engine reports now counts, also below a prompt', async () => {
  write('s1', [prompt('p1', null, 1), reply('r1', 'p1', 2, { input: 10, write: 1000, read: 900_000 }, { model: 'claude-fable-5-2' }), prompt('p2', 'r1', 3), reply('r2', 'p2', 4, { input: 10, write: 1000, read: 400_000 }, { model: 'claude-fable-5-2' })]);
  const context = start();
  store.db.prepare("INSERT INTO context_points (model, point, window) VALUES ('claude-fable-5-2', 167000, 200000)").run();
  store.db.prepare("INSERT INTO context_windows (session_id, window) VALUES ('s1', 200000)").run();

  expect(await context.get('s1')).toMatchObject({ length: 401_010, window: 1_000_000, point: null, percent: 40.101, usable: null });

  store.db.prepare("UPDATE context_points SET window = NULL WHERE model = 'claude-fable-5-2'").run();
  context.changed('s1');
  expect(await context.get('s1')).toMatchObject({ window: 1_000_000, point: null });

  context.record('s1', { model: 'claude-fable-5-2', rawMaxTokens: 1_000_000, autoCompactThreshold: 967_000, isAutoCompactEnabled: true });
  expect(await context.get('s1')).toMatchObject({ window: 1_000_000, point: 967_000 });

  context.record('s1', { model: 'claude-fable-5-2', rawMaxTokens: 300_000, autoCompactThreshold: 267_000, isAutoCompactEnabled: true });
  expect(await context.get('s1')).toMatchObject({ window: 300_000, point: 267_000 });
  expect(context.reported('s1')).toEqual({ window: 300_000, point: 267_000 });
  context.forget((sessionId) => sessionId === 's1');
  expect(context.reported('s1')).toBeNull();
});

test('a <synthetic> reply at the end does not count: the length, the percent, and the model come from the reply before it', async () => {
  write('s1', [prompt('p1', null, 1), reply('r1', 'p1', 2, { input: 10, write: 1000, read: 9000 }), reply('r2', 'r1', 3, { input: 0, write: 0, read: 0 }, { model: '<synthetic>' })]);
  expect(await start().get('s1')).toMatchObject({ model: 'claude-opus-5-5', length: 10_010, percent: 1.001 });
});

test('the context reads the transcript again only at a new reply or Prompt of the main line, so ten tool results in a row cause no read', async () => {
  write('s1', [prompt('p1', null, 1), reply('r1', 'p1', 2, { input: 10, write: 1000, read: 9000 })]);
  const reads = vi.fn(readSession);
  const context = openContext({ db: store.db, readSession: reads, fileOf: (sessionId) => (fs.existsSync(fileOf(sessionId)) ? fileOf(sessionId) : null), launchOf: () => null });
  const changed: string[] = [];
  context.subscribe((sessionId) => changed.push(sessionId));
  await context.get('s1');
  expect(reads).toHaveBeenCalledTimes(1);

  const toolResult = (n: number) => ({ uuid: `t${n}`, parent: null, type: 'user' as const, kind: 'tool-result' as const });
  context.lines('s1', Array.from({ length: 10 }, (_, n) => toolResult(n)));
  await context.get('s1');
  expect(reads).toHaveBeenCalledTimes(1);
  expect(changed).toEqual([]);

  context.lines('s1', [{ uuid: 's9', parent: null, type: 'assistant', kind: 'reply', model: '<synthetic>', usage: {} }]);
  expect(changed).toEqual([]);
  context.lines('s1', [{ uuid: 'r9', parent: null, type: 'assistant', kind: 'reply', model: 'claude-opus-5-5', usage: { input_tokens: 1 } }]);
  expect(changed).toEqual(['s1']);
  await context.get('s1');
  expect(reads).toHaveBeenCalledTimes(2);
});

test('asks for the context of one Session at the same time share one read of the transcript', async () => {
  write('s1', [prompt('p1', null, 1), reply('r1', 'p1', 2, { input: 10, write: 1000, read: 9000 })]);
  const reads = vi.fn(readSession);
  const context = openContext({ db: store.db, readSession: reads, fileOf: (sessionId) => (fs.existsSync(fileOf(sessionId)) ? fileOf(sessionId) : null), launchOf: () => null });

  const views = await Promise.all([context.get('s1'), context.get('s1'), context.get('s1')]);

  expect(reads).toHaveBeenCalledTimes(1);
  expect(views.map((view) => view?.length)).toEqual([10_010, 10_010, 10_010]);
});
