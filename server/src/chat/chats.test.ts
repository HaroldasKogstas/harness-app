import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { endTarget, finalReplyTarget, promptOfTarget, startTarget, type ChatLive, type ChatRow, type ChatTurn, type ChatUpdate, type SendingPrompt } from '@harness/protocol/chat';
import type { RunningTask } from '@harness/extension-api';
import type { Project } from '@harness/protocol/sessions';
import type { ProseWidth, TranscriptView } from '@harness/protocol/settings';
import { migrations } from '../migrations.ts';
import { namingChats, type MadeNames } from '../sessions/made-names.ts';
import { openSessionList, type CoreSessionList } from '../sessions/session-list.ts';
import { openSideStore, type SideStore } from '../side-store.ts';
import { createSessionCache, readSession } from '../transcript/reader.ts';
import { watchTranscripts, type TranscriptWatcher } from '../transcript/watcher.ts';
import { writeLongTranscript } from '../../../test/helpers/long-transcript.ts';
import { chatRuns, openChats, type Chats, type ChatScrolls, type LiveTurns } from './chats.ts';
import { createChatScrolls, createChatViews } from './scrolls.ts';
import { chatFakes } from '../../../test/helpers/chat-fakes.ts';

const fixture = path.join(import.meta.dirname, '..', '..', '..', 'test', 'fixtures', 'transcripts', 'chat', 'cli.jsonl');
const sessionId = 'c4a7e000-0000-4000-8000-000000000001';

let tmp: string;
let claudeFolder: string;
let store: SideStore;
let watcher: TranscriptWatcher;
let list: CoreSessionList;
let chats: Chats;

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-chats-'));
  claudeFolder = path.join(tmp, 'claude');
  fs.mkdirSync(path.join(claudeFolder, 'projects', 'C--work-demo'), { recursive: true });
  store = openSideStore(path.join(tmp, 'data'), migrations);
});

afterEach(async () => {
  chats.close();
  await list.close();
  await watcher.close();
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

async function start(live?: LiveTurns, scrolls?: ChatScrolls, starting?: (sessionId: string) => boolean, running = true, projectOf?: () => Project): Promise<void> {
  watcher = watchTranscripts({ claudeFolder, db: store.db });
  list = openSessionList({ claudeFolder, db: store.db, transcripts: watcher, device: 'PC-1' });
  chats = openChats({ ...chatFakes(), states: { running: () => running, subscribe: () => () => {} }, sessions: list, transcripts: { readSession, subscribe: watcher.subscribe }, ...(live === undefined ? {} : { live }), ...(scrolls === undefined ? {} : { scrolls }), ...(starting === undefined ? {} : { starting }), ...(projectOf === undefined ? {} : { projectOf }) });
  await watcher.ready;
  await list.ready;
}

const transcript = (): string => path.join(claudeFolder, 'projects', 'C--work-demo', `${sessionId}.jsonl`);

const line = (value: Record<string, unknown>): string => `${JSON.stringify(value)}\n`;

const newPrompt = {
  type: 'user',
  uuid: 'c-p5',
  parentUuid: 'c-d4',
  timestamp: '2026-10-02T13:10:00.000Z',
  entrypoint: 'cli',
  cwd: 'C:\\work\\demo',
  gitBranch: 'feature/chat-view',
  origin: { kind: 'human' },
  promptSource: 'typed',
  message: { role: 'user', content: 'One more question.' },
};

test('a chat gets the header and every row of its Session, then a new line of the transcript comes as an update with only the new and changed rows', async () => {
  fs.copyFileSync(fixture, transcript());
  await start();
  const updates: ChatUpdate[] = [];
  chats.open(sessionId, (update) => updates.push(update));

  await vi.waitFor(() => expect(updates).toHaveLength(1));
  expect(updates[0]?.header).toEqual({
    project: { path: 'C:\\work\\demo', name: 'demo', folderGone: !fs.existsSync('C:\\work\\demo') },
    branch: 'feature/chat-view',
    origin: 'cli',
    start: '2026-10-02T12:40:00.000Z',
    version: '2.1.286',
  });
  expect(updates[0]?.rows.map((row) => row.id)).toEqual(['c-p1', 'turn-c-p1', 'c-p2', 'turn-c-p2', 'c-p3', 'turn-c-p3', 'c-p4', 'turn-c-p4']);
  expect(updates[0]?.order).toEqual(updates[0]?.rows.map((row) => row.id));

  fs.appendFileSync(transcript(), line(newPrompt));

  await vi.waitFor(() => expect(updates).toHaveLength(2), { timeout: 5000 });
  expect(updates[1]?.rows).toEqual([expect.objectContaining({ id: 'turn-c-p4', replyKind: 'only' }), { kind: 'prompt', id: 'c-p5', text: 'One more question.', time: '2026-10-02T13:10:00.000Z', pastes: [] }]);
  expect(updates[1]?.order.slice(-2)).toEqual(['turn-c-p4', 'c-p5']);
});

test('in a long Turn, a remote window gets only the new steps, and they make the same Turn', async () => {
  const base = { entrypoint: 'cli', cwd: 'C:\\work\\demo', timestamp: '2026-10-02T12:40:00.000Z' };
  const step = (at: number): string =>
    line({ ...base, type: 'assistant', uuid: `a${at}`, parentUuid: at === 1 ? 'p1' : `r${at - 1}`, message: { id: `m${at}`, role: 'assistant', content: [{ type: 'tool_use', id: `t${at}`, name: 'Bash', input: { command: `npm test -- part${at}` } }], stop_reason: 'tool_use' } }) +
    line({ ...base, type: 'user', uuid: `r${at}`, parentUuid: `a${at}`, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `t${at}`, content: 'ok' }] } });
  fs.writeFileSync(transcript(), line({ ...base, type: 'user', uuid: 'p1', parentUuid: null, origin: { kind: 'human' }, message: { role: 'user', content: 'Run all parts.' } }) + Array.from({ length: 300 }, (_, index) => step(index + 1)).join(''));
  await start();
  const whole: ChatUpdate[] = [];
  const parts: ChatUpdate[] = [];
  chats.open(sessionId, (update) => whole.push(update));
  namingChats(chats, { want: () => {} } as unknown as MadeNames).open(sessionId, (update) => parts.push(update), undefined, false, true);
  const turnOf = (update: ChatUpdate | undefined): ChatTurn => {
    const row = update?.rows.find((item) => item.kind === 'turn');
    if (row?.kind !== 'turn') throw new Error('No Turn.');
    return row;
  };
  await vi.waitFor(() => expect([whole.length, parts.length]).toEqual([1, 1]));
  expect(turnOf(parts[0])).toEqual(turnOf(whole[0]));

  fs.appendFileSync(transcript(), step(301));
  await vi.waitFor(() => expect([whole.length, parts.length]).toEqual([2, 2]), { timeout: 5000 });
  const next = turnOf(parts[1]);
  expect(next.work.length).toBeLessThan(3);
  expect({ ...next, work: [...turnOf(parts[0]).work.slice(0, parts[1]?.stays?.[next.id]), ...next.work] }).toEqual(turnOf(whole[1]));
  expect(JSON.stringify(parts[1]).length).toBeLessThan(JSON.stringify(whole[1]).length / 20);
});

test('the last reply stays the final reply while the next Prompt is on its way to the transcript', async () => {
  fs.copyFileSync(fixture, transcript());
  let sending: SendingPrompt[] = [];
  await start();
  chats.close();
  chats = openChats({ ...chatFakes(), states: { running: () => true, subscribe: () => () => {} }, sessions: list, transcripts: { readSession, subscribe: watcher.subscribe }, sending: () => sending });
  const kindOfLast = async (): Promise<string | undefined> => {
    const updates: ChatUpdate[] = [];
    const chat = chats.open(sessionId, (update) => updates.push(update));
    await vi.waitFor(() => expect(updates).toHaveLength(1));
    chat.close();
    const last = updates[0]?.rows.findLast((row) => row.kind === 'turn');
    return last?.kind === 'turn' ? last.replyKind : undefined;
  };

  expect(await kindOfLast()).toBe('interim');
  sending = [{ id: 'c-p5', parts: [{ kind: 'text', text: 'One more question.' }], at: Date.now() }];
  expect(await kindOfLast()).toBe('only');
  sending = [{ id: 'c-p5', parts: [{ kind: 'text', text: 'Read this too.' }], at: Date.now(), steer: true }];
  expect(await kindOfLast()).toBe('interim');
});

test('a lane follows its Subagent file live, and an update holds the latest task list of the Session', async () => {
  const base = { entrypoint: 'cli', cwd: 'C:\\work\\demo', sessionId, isSidechain: false };
  const assistant = (uuid: string, parentUuid: string | null, time: string, content: unknown[]): Record<string, unknown> => ({ ...base, type: 'assistant', uuid, parentUuid, timestamp: time, message: { id: `m-${uuid}`, role: 'assistant', content, usage: { input_tokens: 10, output_tokens: 2 } } });
  fs.writeFileSync(
    transcript(),
    [
      { ...base, type: 'user', uuid: 'p1', parentUuid: null, timestamp: '2026-10-02T12:40:00.000Z', origin: { kind: 'human' }, message: { role: 'user', content: 'Check it.' } },
      assistant('a1', 'p1', '2026-10-02T12:40:01.000Z', [{ type: 'tool_use', id: 't1', name: 'TodoWrite', input: { todos: [{ content: 'Check', status: 'in_progress', activeForm: 'Checking' }] } }]),
      { ...base, type: 'user', uuid: 'r1', parentUuid: 'a1', timestamp: '2026-10-02T12:40:02.000Z', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'Saved.' }] } },
      assistant('a2', 'r1', '2026-10-02T12:40:03.000Z', [{ type: 'tool_use', id: 't2', name: 'Agent', input: { description: 'Look around', subagent_type: 'Explore', prompt: 'Look.' } }]),
    ]
      .map(line)
      .join(''),
  );
  const folder = path.join(claudeFolder, 'projects', 'C--work-demo', sessionId, 'subagents');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'agent-x1.meta.json'), JSON.stringify({ toolUseId: 't2', agentType: 'Explore' }));
  const sub = (uuid: string, parentUuid: string | null, time: string, id: string, name: string): string =>
    line({ ...assistant(uuid, parentUuid, time, [{ type: 'tool_use', id, name, input: { pattern: name } }]), isSidechain: true, agentId: 'x1' });
  fs.writeFileSync(path.join(folder, 'agent-x1.jsonl'), sub('s1', null, '2026-10-02T12:40:04.000Z', 'st1', 'Grep'));
  await start();
  const updates: ChatUpdate[] = [];
  chats.open(sessionId, (update) => updates.push(update));
  const lane = () => {
    const turn = updates.at(-1)?.rows.find((row) => row.kind === 'turn');
    const agent = turn?.kind === 'turn' ? turn.work.find((item) => item.kind === 'tool' && item.name === 'Agent') : undefined;
    return agent?.kind === 'tool' ? agent.subagent : null;
  };

  await vi.waitFor(() => expect(lane()).toMatchObject({ uses: 1, running: true, now: 'Search for Grep' }));
  expect(updates.at(-1)?.tasks).toEqual([{ subject: 'Check', active: 'Checking', status: 'in_progress' }]);

  fs.appendFileSync(path.join(folder, 'agent-x1.jsonl'), sub('s2', 's1', '2026-10-02T12:40:09.000Z', 'st2', 'Glob'));
  await vi.waitFor(() => expect(lane()).toMatchObject({ uses: 2, ms: 5000, running: true, now: 'Find Glob' }), { timeout: 5000 });
  expect((await chats.detail(sessionId, 't2'))?.tools?.map((tool) => tool.name)).toEqual(['Grep', 'Glob']);
  expect(await chats.detail(sessionId, 't1')).not.toHaveProperty('tools');
});

test('a chat keeps the rows of the main transcript when the read of the Subagents fails, and a find that waits gets its answer', async () => {
  fs.copyFileSync(fixture, transcript());
  await start();
  chats.close();
  let fail = (): void => {};
  const read = new Promise<void>((_resolve, reject) => (fail = () => reject(new Error('The file is locked.'))));
  const broken: typeof readSession = async (file, how = {}) => {
    how.onMain?.(await readSession(file));
    await read;
    return readSession(file);
  };
  chats = openChats({ ...chatFakes(), sessions: list, transcripts: { readSession: broken, subscribe: watcher.subscribe } });
  const updates: ChatUpdate[] = [];
  const chat = chats.open(sessionId, (update) => updates.push(update));
  await vi.waitFor(() => expect(updates).toHaveLength(1));
  const found = vi.fn();
  void chat.find('build').then(found);

  fail();
  await vi.waitFor(() => expect(found).toHaveBeenCalled());
  expect(updates.at(-1)?.order).toEqual(updates[0]?.order);
});

test('a chat shows the rows of the main transcript before the Subagents are read, and a find and a jump wait for the whole Session', async () => {
  fs.copyFileSync(fixture, transcript());
  await start();
  chats.close();
  let whole = (): void => {};
  const read = new Promise<void>((resolve) => (whole = resolve));
  const slow: typeof readSession = async (file, how = {}) => {
    const model = await readSession(file, { ...how, onMain: () => {} });
    how.onMain?.({ ...model, subagents: [] });
    await read;
    return model;
  };
  chats = openChats({ ...chatFakes(), sessions: list, transcripts: { readSession: slow, subscribe: watcher.subscribe } });
  const updates: ChatUpdate[] = [];
  const chat = chats.open(sessionId, (update) => updates.push(update));

  await vi.waitFor(() => expect(updates).toHaveLength(1));
  expect(updates[0]?.rows.at(-1)?.id).toBe('turn-c-p4');
  const found = vi.fn();
  void chat.find('build').then(found);
  chat.jump('c-p1');
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(found).not.toHaveBeenCalled();
  expect(updates).toHaveLength(1);

  whole();
  await vi.waitFor(() => expect(found).toHaveBeenCalled());
  expect(updates.at(-1)?.focus).toMatchObject({ row: 'c-p1' });
});

test('an open chat goes on when the transcript moves to another Project folder: it keeps its rows, gets no empty update, and shows the lines of the moved file', async () => {
  fs.copyFileSync(fixture, transcript());
  await start();
  const updates: ChatUpdate[] = [];
  chats.open(sessionId, (update) => updates.push(update));
  await vi.waitFor(() => expect(updates).toHaveLength(1));
  const before = fs.readFileSync(transcript(), 'utf8');
  const gone = new Promise<void>((resolve) => {
    const off = watcher.subscribe((event) => {
      if (event.type !== 'gone') return;
      off();
      resolve();
    });
  });

  fs.rmSync(transcript());
  await gone;
  const moved = path.join(claudeFolder, 'projects', 'C--work-demo-worktree-02', `${sessionId}.jsonl`);
  fs.mkdirSync(path.dirname(moved), { recursive: true });
  fs.writeFileSync(moved, `${before}${line({ type: 'relocated', sessionId, relocatedCwd: 'C:\\work\\demo-worktree-02' })}${line({ ...newPrompt, cwd: 'C:\\work\\demo-worktree-02' })}`);

  await vi.waitFor(() => expect(updates.at(-1)?.order.at(-1)).toBe('c-p5'), { timeout: 5000 });
  expect(updates.every((update) => update.order.length >= 8)).toBe(true);
  expect(updates.slice(1).flatMap((update) => update.rows.map((row) => row.id))).not.toContain('c-p1');
  expect(updates.at(-1)?.header?.project?.path).toBe('C:\\work\\demo-worktree-02');
});

test('a new Harness Session that has no transcript lines yet gets a Harness header with its Project and no rows, not the notice of an unknown Session', async () => {
  const project: Project = { path: 'C:\\work\\demo', name: 'demo', folderGone: false };
  await start(undefined, undefined, (id) => id === sessionId, true, () => project);
  const updates: ChatUpdate[] = [];
  chats.open(sessionId, (update) => updates.push(update));
  await vi.waitFor(() => expect(updates).toEqual([{ header: { project, branch: null, origin: 'harness', start: null, version: null }, tasks: [], background: [], rows: [], order: [], live: null, focus: null, view: 'normal', width: 'text' }]));
});

test('a chat of a Session that the list does not hold yet has no header, and it gets the rows when the transcript comes; a closed chat gets no more updates', async () => {
  await start();
  const updates: ChatUpdate[] = [];
  const chat = chats.open(sessionId, (update) => updates.push(update));

  await vi.waitFor(() => expect(updates).toEqual([{ header: null, tasks: [], background: [], rows: [], order: [], live: null, focus: null, view: 'normal', width: 'text' }]));

  fs.copyFileSync(fixture, transcript());
  await vi.waitFor(() => expect(updates.at(-1)?.order).toHaveLength(8), { timeout: 5000 });
  expect(updates.at(-1)?.header).toMatchObject({ origin: 'cli', branch: 'feature/chat-view' });

  chat.close();
  const seen = updates.length;
  fs.appendFileSync(transcript(), line(newPrompt));
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect(updates).toHaveLength(seen);
});

test('while the Session list is not complete, a chat of a Session that the list does not hold yet gets no update, so it waits; it gets the rows when the list adds the Session, and the notice of an unknown Session only when the list is complete', async () => {
  let complete = (): void => {};
  const listed = new Promise<void>((resolve) => {
    complete = resolve;
  });
  watcher = watchTranscripts({ claudeFolder, db: store.db });
  list = openSessionList({ claudeFolder, db: store.db, transcripts: watcher, device: 'PC-1' });
  chats = openChats({ ...chatFakes(), listed, sessions: list, transcripts: { readSession, subscribe: watcher.subscribe } });
  await watcher.ready;
  await list.ready;
  const known: ChatUpdate[] = [];
  const unknown: ChatUpdate[] = [];
  chats.open(sessionId, (update) => known.push(update));
  chats.open('c4a7e000-0000-4000-8000-00000000dead', (update) => unknown.push(update));
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect([known, unknown]).toEqual([[], []]);

  fs.copyFileSync(fixture, transcript());
  await vi.waitFor(() => expect(known.at(-1)?.order).toHaveLength(8), { timeout: 5000 });
  expect(known.every((update) => update.header !== null)).toBe(true);
  expect(unknown).toEqual([]);

  complete();
  await vi.waitFor(() => expect(unknown).toEqual([expect.objectContaining({ header: null, rows: [] })]));
});

test('the raw output of a tool call opens from its result, and a tool output in a file opens only from the tool-results folder of the Session, by its file name; a path elsewhere, a local secret, or a UNC path gives the preview', async () => {
  const base = { parentUuid: null, entrypoint: 'cli', cwd: 'C:\\work\\demo', timestamp: '2026-10-02T12:40:00.000Z' };
  const callOf = (uuid: string, parentUuid: string, id: string): Record<string, unknown> => ({
    ...base,
    type: 'assistant',
    uuid,
    parentUuid,
    message: { id: `m-${uuid}`, role: 'assistant', content: [{ type: 'tool_use', id, name: 'Bash', input: { command: 'ls' } }], stop_reason: 'tool_use' },
  });
  const resultOf = (uuid: string, parentUuid: string, id: string, content: string): Record<string, unknown> => ({
    ...base,
    type: 'user',
    uuid,
    parentUuid,
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] },
  });
  const folder = path.join(claudeFolder, 'projects', 'C--work-demo', sessionId, 'tool-results');
  fs.mkdirSync(folder, { recursive: true });
  const kept = path.join(folder, 'kept-output.txt');
  fs.writeFileSync(kept, 'The whole kept output.');
  const secret = path.join(tmp, 'id_ed25519');
  fs.writeFileSync(secret, 'made-up secret key');
  const persisted = (to: string, preview: string): string => `<persisted-output>\nOutput too large (2KB). Full output saved to: ${to}\n\nPreview (first 2KB):\n${preview}</persisted-output>`;
  fs.writeFileSync(
    transcript(),
    [
      { ...base, type: 'user', uuid: 'p1', origin: { kind: 'human' }, message: { role: 'user', content: 'List it.' } },
      callOf('a1', 'p1', 't1'),
      resultOf('r1', 'a1', 't1', '\x1b[31ma.ts\x1b[0m\n\x1b[1;38;5;12mb.ts\x1b[0m'),
      callOf('a2', 'r1', 't2'),
      resultOf('r2', 'a2', 't2', `<persisted-output>\nOutput too large (2KB). Full output saved to: ${kept}\n\nPreview (first 2KB):\nThe whole</persisted-output>`),
      callOf('a3', 'r2', 't3'),
      resultOf('r3', 'a3', 't3', '<persisted-output>\nOutput too large (2KB). Full output saved to: C:\\gone\\tool-results\\big-3.txt\n\nPreview (first 2KB):\nThe moved</persisted-output>'),
      callOf('a4', 'r3', 't4'),
      resultOf('r4', 'a4', 't4', persisted(secret, 'The secret preview')),
      callOf('a5', 'r4', 't5'),
      resultOf('r5', 'a5', 't5', persisted('\\\\attacker.example@80\\s\\x.txt', 'The far preview')),
    ]
      .map(line)
      .join(''),
  );
  fs.writeFileSync(path.join(folder, 'big-3.txt'), 'The whole moved output.');
  await start();

  await vi.waitFor(async () => expect(await chats.output(sessionId, 't1')).toBe('a.ts\nb.ts'));
  expect(await chats.output(sessionId, 't2')).toBe('The whole kept output.');
  expect(await chats.output(sessionId, 't3')).toBe('The whole moved output.');
  expect(await chats.output(sessionId, 't4')).toBe(persisted(secret, 'The secret preview'));
  expect(await chats.output(sessionId, 't5')).toBe(persisted('\\\\attacker.example@80\\s\\x.txt', 'The far preview'));
  expect(await chats.output(sessionId, 'no-such-call')).toBeNull();
});

test('the live Turn of a Harness Session comes as an update with no rows and writes no row again, and a background call shows the last 5 lines of its output file until its task reports back', async () => {
  const outputFile = path.join(tmp, 'bg1.output');
  fs.writeFileSync(outputFile, ['one', 'two', 'three', 'four', 'five', 'six'].join('\n'));
  const base = { entrypoint: 'cli', cwd: 'C:\\work\\demo', timestamp: '2026-10-02T12:40:00.000Z' };
  fs.writeFileSync(
    transcript(),
    [
      { ...base, type: 'user', uuid: 'p1', parentUuid: null, origin: { kind: 'human' }, message: { role: 'user', content: 'Build it.' } },
      { ...base, type: 'assistant', uuid: 'a1', parentUuid: 'p1', message: { id: 'm1', role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm run build', run_in_background: true } }], stop_reason: 'tool_use' } },
      { ...base, type: 'user', uuid: 'r1', parentUuid: 'a1', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: `Command running in background with ID: bg1. Output is being written to: ${outputFile}` }] } },
    ]
      .map(line)
      .join(''),
  );
  let current: ChatLive | null = null;
  const listeners = new Set<(sessionId: string) => void>();
  await start({ get: () => current, subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)) });
  const updates: ChatUpdate[] = [];
  chats.open(sessionId, (update) => updates.push(update));
  await vi.waitFor(() => expect(updates).toHaveLength(1));
  const turn = updates[0]?.rows.find((row) => row.kind === 'turn');
  expect(turn?.kind === 'turn' && turn.work[0]).toMatchObject({ kind: 'tool', outputFile, tail: ['two', 'three', 'four', 'five', 'six'] });

  current = { startedAt: 1, outputTokens: 120, now: 'Bash(npm run build)', reply: '', toolSeconds: 4, waiting: null, activity: null };
  const written = vi.spyOn(JSON, 'stringify');
  for (const listener of listeners) listener(sessionId);

  await vi.waitFor(() => expect(updates.at(-1)?.live).toEqual(current));
  expect(updates.at(-1)?.rows).toEqual([]);
  expect(written.mock.calls.filter(([value]) => value === turn)).toEqual([]);
  written.mockRestore();

  fs.appendFileSync(outputFile, '\nseven');
  await vi.waitFor(() => expect(JSON.stringify(updates.at(-1)?.rows)).toContain('seven'), { timeout: 5000 });
});

test('the last streamed words of a Turn stay in the live Turn after its end until the transcript has the reply, and for one second at most', async () => {
  const base = { entrypoint: 'cli', cwd: 'C:\\work\\demo', timestamp: '2026-10-02T12:40:00.000Z' };
  fs.writeFileSync(transcript(), line({ ...base, type: 'user', uuid: 'p1', parentUuid: null, origin: { kind: 'human' }, message: { role: 'user', content: 'Build it.' } }) + line({ ...base, type: 'assistant', uuid: 'a1', parentUuid: 'p1', message: { id: 'm1', role: 'assistant', content: [{ type: 'thinking', thinking: '' }], stop_reason: null } }));
  const words: ChatLive = { startedAt: 1, outputTokens: 4, now: null, reply: 'The build runs.', toolSeconds: null, waiting: null, activity: null };
  let current: ChatLive | null = words;
  const listeners = new Set<(sessionId: string) => void>();
  await start({ get: () => current, subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)) });
  const updates: ChatUpdate[] = [];
  chats.open(sessionId, (update) => updates.push(update));
  await vi.waitFor(() => expect(updates.at(-1)?.live).toEqual(words));
  const tell = (live: ChatLive | null): void => {
    current = live;
    for (const listener of listeners) listener(sessionId);
  };

  tell(null);
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(updates.at(-1)?.live).toEqual(words);
  await vi.waitFor(() => expect(updates.at(-1)?.live).toBeNull(), { timeout: 3000 });

  tell(words);
  await vi.waitFor(() => expect(updates.at(-1)?.live).toEqual(words));
  tell(null);
  await new Promise((resolve) => setTimeout(resolve, 200));
  const from = updates.length;
  fs.appendFileSync(transcript(), line({ ...base, type: 'assistant', uuid: 'a2', parentUuid: 'a1', message: { id: 'm1', role: 'assistant', content: [{ type: 'text', text: 'The build runs.' }], stop_reason: 'end_turn' } }));
  await vi.waitFor(() => expect(updates.at(-1)?.live).toBeNull());
  const shown = updates.slice(from).filter((update) => update.live === null)[0];
  expect(shown?.rows.find((row) => row.kind === 'turn')).toMatchObject({ reply: 'The build runs.', end: 'reply' });
});

test('a Turn whose Session does not run any more and that has no answer is at rest, and a Turn that runs or has its answer is not', async () => {
  const base = { entrypoint: 'cli', cwd: 'C:\\work\\demo', timestamp: '2026-10-02T12:40:00.000Z' };
  const nudge = { ...base, type: 'user', uuid: 'n1', parentUuid: 'p1', isMeta: true, message: { role: 'user', content: '[Your previous response had no visible output. Please continue and produce a user-visible response.]' } };
  const answer = { ...base, type: 'assistant', uuid: 'a1', parentUuid: 'n1', message: { id: 'm1', role: 'assistant', content: [{ type: 'text', text: 'It builds.' }], stop_reason: 'end_turn' } };
  fs.writeFileSync(transcript(), line({ ...base, type: 'user', uuid: 'p1', parentUuid: null, origin: { kind: 'human' }, message: { role: 'user', content: 'Build it.' } }) + line(nudge));
  let running = true;
  const listeners = new Set<(sessionId: string) => void>();
  await start();
  chats.close();
  chats = openChats({ ...chatFakes(), states: { running: () => running, subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)) }, sessions: list, transcripts: { readSession, subscribe: watcher.subscribe } });
  const updates: ChatUpdate[] = [];
  chats.open(sessionId, (update) => updates.push(update));
  await vi.waitFor(() => expect(updates).toHaveLength(1));
  expect(updates[0]).not.toHaveProperty('atRest');

  running = false;
  for (const listener of listeners) listener(sessionId);
  await vi.waitFor(() => expect(updates.at(-1)?.atRest).toBe(true));

  fs.appendFileSync(transcript(), line(answer));
  await vi.waitFor(() => expect(updates.at(-1)).not.toHaveProperty('atRest'), { timeout: 5000 });
});

test('the last streamed words of a Turn that is one message stay after its end until the transcript has the reply, also after an older Turn that ended', async () => {
  const base = { entrypoint: 'cli', cwd: 'C:\\work\\demo', timestamp: '2026-10-02T12:40:00.000Z' };
  const prompt = (uuid: string, parentUuid: string | null, content: string): string => line({ ...base, type: 'user', uuid, parentUuid, origin: { kind: 'human' }, message: { role: 'user', content } });
  const reply = (uuid: string, parentUuid: string, text: string): string => line({ ...base, type: 'assistant', uuid, parentUuid, message: { id: `m-${uuid}`, role: 'assistant', content: [{ type: 'text', text }], stop_reason: 'end_turn' } });
  fs.writeFileSync(transcript(), prompt('p1', null, 'Build it.') + reply('a1', 'p1', 'The build runs.') + prompt('p2', 'a1', 'Is it done?'));
  const words: ChatLive = { startedAt: 1, outputTokens: 4, now: null, reply: 'It is done.', toolSeconds: null, waiting: null, activity: null };
  let current: ChatLive | null = words;
  const listeners = new Set<(sessionId: string) => void>();
  await start({ get: () => current, subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)) });
  const updates: ChatUpdate[] = [];
  chats.open(sessionId, (update) => updates.push(update));
  await vi.waitFor(() => expect(updates.at(-1)?.live).toEqual(words));

  current = null;
  for (const listener of listeners) listener(sessionId);
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(updates.at(-1)?.live).toEqual(words);
  const from = updates.length;
  fs.appendFileSync(transcript(), reply('a2', 'p2', 'It is done.'));
  await vi.waitFor(() => expect(updates.at(-1)?.live).toBeNull());
  expect(updates.slice(from).filter((update) => update.live === null)[0]?.order).toContain('turn-p2');
});

test('an update counts the background tasks after the Turn ended from the rows, or takes the count of the Engine, and a state event sends a new count', async () => {
  const outputFile = path.join(tmp, 'bg1.output');
  fs.writeFileSync(outputFile, 'one');
  const base = { entrypoint: 'cli', cwd: 'C:\\work\\demo', timestamp: '2026-10-02T12:40:00.000Z' };
  fs.writeFileSync(
    transcript(),
    [
      { ...base, type: 'user', uuid: 'p1', parentUuid: null, origin: { kind: 'human' }, message: { role: 'user', content: 'Build it.' } },
      { ...base, type: 'assistant', uuid: 'a1', parentUuid: 'p1', message: { id: 'm1', role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm run build', run_in_background: true } }], stop_reason: 'tool_use' } },
      { ...base, type: 'user', uuid: 'r1', parentUuid: 'a1', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: `Command running in background with ID: bg1. Output is being written to: ${outputFile}` }] } },
      { ...base, type: 'assistant', uuid: 'a2', parentUuid: 'r1', message: { id: 'm2', role: 'assistant', content: [{ type: 'text', text: 'The build runs in the background.' }], stop_reason: 'end_turn' } },
    ]
      .map(line)
      .join(''),
  );
  let engine: RunningTask[] | null = null;
  const listeners = new Set<(sessionId: string) => void>();
  watcher = watchTranscripts({ claudeFolder, db: store.db });
  list = openSessionList({ claudeFolder, db: store.db, transcripts: watcher, device: 'PC-1' });
  chats = openChats({ ...chatFakes(), states: { running: () => true, background: () => engine, subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)) }, sessions: list, transcripts: { readSession, subscribe: watcher.subscribe } });
  await watcher.ready;
  await list.ready;
  const updates: ChatUpdate[] = [];
  chats.open(sessionId, (update) => updates.push(update));

  const started = Date.parse(base.timestamp);
  await vi.waitFor(() => expect(updates.at(-1)?.background).toEqual([{ id: 't1', kind: 'shell', title: 'npm run build', startedAt: started, line: 'one', toolUseId: 't1', stoppable: false }]));
  engine = [
    { id: 'bg1', kind: 'shell', name: 'Build the app', startedAt: 5, lastTool: null, summary: null, toolUseId: 't1' },
    { id: 'ag1', kind: 'agent', name: 'Review the diff', startedAt: 6, lastTool: 'Read', summary: null },
  ];
  for (const listener of listeners) listener(sessionId);
  await vi.waitFor(() =>
    expect(updates.at(-1)?.background).toEqual([
      { id: 'bg1', kind: 'shell', title: 'Build the app', startedAt: 5, line: 'one', toolUseId: 't1', stoppable: true },
      { id: 'ag1', kind: 'agent', title: 'Review the diff', startedAt: 6, line: 'Read', toolUseId: null, stoppable: true },
    ]),
  );
});

test('a background call of a Session that does not run shows no output tail, and its chat reads the transcript no more', async () => {
  const outputFile = path.join(tmp, 'bg1.output');
  fs.writeFileSync(outputFile, 'one');
  const base = { entrypoint: 'cli', cwd: 'C:\\work\\demo', timestamp: '2026-10-02T12:40:00.000Z' };
  fs.writeFileSync(
    transcript(),
    [
      { ...base, type: 'user', uuid: 'p1', parentUuid: null, origin: { kind: 'human' }, message: { role: 'user', content: 'Build it.' } },
      { ...base, type: 'assistant', uuid: 'a1', parentUuid: 'p1', message: { id: 'm1', role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm run build', run_in_background: true } }], stop_reason: 'tool_use' } },
      { ...base, type: 'user', uuid: 'r1', parentUuid: 'a1', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: `Command running in background with ID: bg1. Output is being written to: ${outputFile}` }] } },
    ]
      .map(line)
      .join(''),
  );
  await start(undefined, undefined, undefined, false);
  const reads = vi.spyOn(list, 'get');
  const updates: ChatUpdate[] = [];
  chats.open(sessionId, (update) => updates.push(update));
  await vi.waitFor(() => expect(updates).toHaveLength(1));
  const turn = updates[0]?.rows.find((row) => row.kind === 'turn');
  expect(turn?.kind === 'turn' && turn.work[0]).toMatchObject({ kind: 'tool', outputFile: null, tail: null });
  const seen = reads.mock.calls.length;

  await new Promise((resolve) => setTimeout(resolve, 2500));
  expect(reads.mock.calls.length).toBe(seen);
});

function shownOf(updates: readonly ChatUpdate[]): ChatRow[] {
  const rows = new Map<string, ChatRow>();
  for (const update of updates) for (const row of update.rows) rows.set(row.id, row);
  return (updates.at(-1)?.order ?? []).flatMap((id) => rows.get(id) ?? []);
}

const turnsOf = (rows: readonly ChatRow[]): number => rows.filter((row) => row.kind === 'turn').length;

test('the chat counts a Session as running while a turn runs, while Claude waits for you, and while a background task runs after the turn, so a background call keeps its output tail', () => {
  const idle = { state: 'idle', needs: null, tasks: false, busy: false, turnEnd: 1 } as const;
  expect(chatRuns(idle)).toBe(false);
  expect(chatRuns({ ...idle, tasks: true, busy: true })).toBe(true);
  expect(chatRuns({ ...idle, state: 'running', busy: true })).toBe(true);
  expect(chatRuns({ ...idle, state: 'needs-you', needs: { kind: 'permission', detail: null } })).toBe(true);
  expect(chatRuns({ ...idle, state: 'needs-you', needs: { kind: 'error', detail: null } })).toBe(false);
});

test('a long Session opens with its newest Turns and a placeholder row for the older part; each load adds a part, at most 3 parts stay in the page, and a jump loads its part first and opens its fold', async () => {
  writeLongTranscript(transcript(), 258, sessionId);
  await start();
  const updates: ChatUpdate[] = [];
  const chat = chats.open(sessionId, (update) => updates.push(update));
  await vi.waitFor(() => expect(updates).toHaveLength(1));

  expect(turnsOf(shownOf(updates))).toBe(58);
  expect(shownOf(updates)[0]).toEqual({ kind: 'gap', id: 'gap-above', part: 6, text: '210 Turns and 8 Subagent reports · not loaded yet · loads as you scroll' });
  expect(shownOf(updates).at(-1)?.id).toBe('turn-L257-p');

  chat.load(6);
  expect(turnsOf(shownOf(updates))).toBe(88);
  chat.load(5);
  expect(turnsOf(shownOf(updates))).toBe(90);
  expect(shownOf(updates).at(-1)).toMatchObject({ kind: 'gap', id: 'gap-below', part: 8 });

  chat.jump('L3-c');
  expect(updates.at(-1)?.focus).toEqual({ id: 1, row: 'turn-L3-p', offset: null, open: true, folds: [] });
  expect(shownOf(updates)[0]?.id).toBe('L0-p');
  expect(shownOf(updates).some((row) => row.id === 'turn-L3-p')).toBe(true);
});

test('a jump to the start of a long Session loads its first part and goes to its first row', async () => {
  writeLongTranscript(transcript(), 258, sessionId);
  await start();
  const updates: ChatUpdate[] = [];
  const chat = chats.open(sessionId, (update) => updates.push(update));
  await vi.waitFor(() => expect(updates).toHaveLength(1));

  chat.jump(startTarget);
  expect(shownOf(updates)[0]?.id).toBe('L0-p');
  expect(updates.at(-1)?.focus).toMatchObject({ row: 'L0-p', offset: null });
});

test('a jump to the end gets an answer also when the end shows already, so the chat does not wait for a message that never comes', async () => {
  writeLongTranscript(transcript(), 258, sessionId);
  await start();
  const updates: ChatUpdate[] = [];
  const chat = chats.open(sessionId, (update) => updates.push(update));
  await vi.waitFor(() => expect(updates).toHaveLength(1));

  chat.jump(endTarget);
  expect(updates).toHaveLength(2);
  expect(shownOf(updates).at(-1)?.id).toBe('turn-L257-p');
});

test('a load of a part that does not touch the shown parts does nothing, so a late load cannot move the chat away from its end after a jump there', async () => {
  writeLongTranscript(transcript(), 258, sessionId);
  await start();
  const updates: ChatUpdate[] = [];
  const chat = chats.open(sessionId, (update) => updates.push(update));
  await vi.waitFor(() => expect(updates).toHaveLength(1));

  chat.jump('L3-c');
  expect(shownOf(updates).at(-1)).toMatchObject({ kind: 'gap', id: 'gap-below', part: 1 });
  chat.jump(endTarget);
  chat.load(1);
  expect(shownOf(updates).at(-1)?.id).toBe('turn-L257-p');
});

test('a jump to the next or the previous Final reply goes from a row to the nearest Turn with a final reply, skips the interim replies, and loads its part first', async () => {
  writeLongTranscript(transcript(), 258, sessionId);
  await start();
  const updates: ChatUpdate[] = [];
  const chat = chats.open(sessionId, (update) => updates.push(update));
  await vi.waitFor(() => expect(updates).toHaveLength(1));

  chat.jump(finalReplyTarget('previous', 'L5-p'));
  expect(updates.at(-1)?.focus).toMatchObject({ row: 'turn-L4-p', open: false });
  expect(shownOf(updates).some((row) => row.id === 'turn-L4-p')).toBe(true);
  chat.jump(finalReplyTarget('next', 'turn-L9-p'));
  expect(updates.at(-1)?.focus).toMatchObject({ row: 'turn-L10-h' });
  chat.jump(finalReplyTarget('previous', 'turn-L10-h'));
  expect(updates.at(-1)?.focus).toMatchObject({ row: 'turn-L9-p' });
  const last = updates.length;
  chat.jump(finalReplyTarget('next', 'turn-L256-p'));
  expect(updates).toHaveLength(last);
});

test('a jump to the Prompt of a reply goes to the last Prompt before that reply, and loads its part first', async () => {
  writeLongTranscript(transcript(), 258, sessionId);
  await start();
  const updates: ChatUpdate[] = [];
  const chat = chats.open(sessionId, (update) => updates.push(update));
  await vi.waitFor(() => expect(updates).toHaveLength(1));

  chat.jump(promptOfTarget('turn-L10-h'));
  expect(updates.at(-1)?.focus).toMatchObject({ row: 'L10-p', open: false });
  expect(shownOf(updates).some((row) => row.id === 'L10-p')).toBe(true);
  chat.jump(promptOfTarget('turn-L9-p'));
  expect(updates.at(-1)?.focus).toMatchObject({ row: 'L9-p' });
  const last = updates.length;
  chat.jump(promptOfTarget('no-such-row'));
  expect(updates).toHaveLength(last);
});

test('each Session keeps its scroll position, and the next open starts at that row', async () => {
  writeLongTranscript(transcript(), 258, sessionId);
  const scrolls = createChatScrolls(store.db);
  await start(undefined, scrolls);
  chats.scroll(sessionId, { row: 'L100-p', offset: 40 });
  const updates: ChatUpdate[] = [];
  chats.open(sessionId, (update) => updates.push(update));

  await vi.waitFor(() => expect(updates).toHaveLength(1));
  expect(updates[0]?.focus).toEqual({ id: 0, row: 'L100-p', offset: 40, open: false });
  expect(shownOf(updates).some((row) => row.id === 'L100-p')).toBe(true);
  chats.scroll(sessionId, null);
  expect(scrolls.get(sessionId)).toBeNull();
});

test('each Session keeps its own Transcript view, and the Default Transcript view and the Prose width of settings.json apply to the others', async () => {
  fs.copyFileSync(fixture, transcript());
  let settings: { defaultTranscriptView: TranscriptView; proseWidth: ProseWidth } = { defaultTranscriptView: 'thinking', proseWidth: 'full' };
  const listeners = new Set<() => void>();
  watcher = watchTranscripts({ claudeFolder, db: store.db });
  list = openSessionList({ claudeFolder, db: store.db, transcripts: watcher, device: 'PC-1' });
  chats = openChats({ ...chatFakes(),
    sessions: list,
    transcripts: { readSession, subscribe: watcher.subscribe },
    views: createChatViews(store.db),
    settings: { current: () => settings, subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)) },
  });
  await watcher.ready;
  await list.ready;
  const updates: ChatUpdate[] = [];
  chats.open(sessionId, (update) => updates.push(update));
  await vi.waitFor(() => expect(updates).toHaveLength(1));
  expect(updates[0]).toMatchObject({ view: 'thinking', width: 'full' });

  chats.view(sessionId, 'verbose');
  expect(updates.at(-1)).toMatchObject({ view: 'verbose', rows: [] });

  settings = { defaultTranscriptView: 'normal', proseWidth: 'text' };
  for (const listener of listeners) listener();
  expect(updates.at(-1)).toMatchObject({ view: 'verbose', width: 'text' });
});

test('a sent Prompt of a Harness Session shows its paste chips from the record of the side store, and a line with inline_pastes shows them from the transcript', async () => {
  const base = { entrypoint: 'sdk-ts', cwd: 'C:\work\demo', timestamp: '2026-10-02T12:40:00.000Z' };
  fs.writeFileSync(
    transcript(),
    [
      { ...base, type: 'user', uuid: 'p1', parentUuid: null, origin: { kind: 'human' }, message: { role: 'user', content: 'See: one\ntwo\nthree\nfour' } },
      { ...base, type: 'user', uuid: 'p2', parentUuid: 'p1', origin: { kind: 'human' }, inline_pastes: ['five\nsix\nseven\neight'], message: { role: 'user', content: 'And: five\nsix\nseven\neight' } },
    ]
      .map(line)
      .join(''),
  );
  watcher = watchTranscripts({ claudeFolder, db: store.db });
  list = openSessionList({ claudeFolder, db: store.db, transcripts: watcher, device: 'PC-1' });
  chats = openChats({ ...chatFakes(),
    sessions: list,
    transcripts: { readSession, subscribe: watcher.subscribe },
    prompts: { parts: (_sessionId, uuid) => (uuid === 'p1' ? [{ kind: 'text', text: 'See: ' }, { kind: 'paste', id: 1, text: 'one\ntwo\nthree\nfour' }] : null) },
  });
  await watcher.ready;
  await list.ready;
  const updates: ChatUpdate[] = [];
  chats.open(sessionId, (update) => updates.push(update));

  await vi.waitFor(() => expect(updates).toHaveLength(1));
  expect(updates[0]?.rows.flatMap((row) => (row.kind === 'prompt' ? [row.pastes] : []))).toEqual([['one\ntwo\nthree\nfour'], ['five\nsix\nseven\neight']]);
});

test('a sent Prompt of a Harness Session shows its files from the record of the side store, with the text that you wrote', async () => {
  const base = { entrypoint: 'sdk-ts', cwd: 'C:\work\demo', timestamp: '2026-10-02T12:40:00.000Z' };
  fs.writeFileSync(transcript(), [{ ...base, type: 'user', uuid: 'p1', parentUuid: null, origin: { kind: 'human' }, message: { role: 'user', content: 'Read it\n\n@C:/data/attachments/s1/ab-spec.pdf' } }].map(line).join(''));
  const pdf = { kind: 'file' as const, text: '' as const, name: 'spec.pdf', path: 'C:\data\attachments\s1\ab-spec.pdf', size: 3, mime: 'application/pdf' };
  watcher = watchTranscripts({ claudeFolder, db: store.db });
  list = openSessionList({ claudeFolder, db: store.db, transcripts: watcher, device: 'PC-1' });
  chats = openChats({ ...chatFakes(), sessions: list, transcripts: { readSession, subscribe: watcher.subscribe }, prompts: { parts: () => [{ kind: 'text', text: 'Read it' }, pdf] } });
  await watcher.ready;
  await list.ready;
  const updates: ChatUpdate[] = [];
  chats.open(sessionId, (update) => updates.push(update));

  await vi.waitFor(() => expect(updates).toHaveLength(1));
  expect(updates[0]?.rows[0]).toMatchObject({ kind: 'prompt', text: 'Read it', files: [pdf] });
});

test('a task update in the last Turn reaches the chat while the page shows an old part', async () => {
  writeLongTranscript(transcript(), 258, sessionId);
  await start();
  const updates: ChatUpdate[] = [];
  const chat = chats.open(sessionId, (update) => updates.push(update));
  await vi.waitFor(() => expect(updates).toHaveLength(1));
  chat.jump('L3-c');

  const base = { entrypoint: 'cli', cwd: 'C:\\work\\long', sessionId, isSidechain: false };
  const todo = (uuid: string, parentUuid: string, status: string): string =>
    line({ ...base, type: 'assistant', uuid, parentUuid, timestamp: '2026-10-09T12:00:01.000Z', message: { id: `m-${uuid}`, role: 'assistant', content: [{ type: 'tool_use', id: `t-${uuid}`, name: 'TodoWrite', input: { todos: [{ content: 'Ship', status, activeForm: 'Shipping' }] } }] } });
  fs.appendFileSync(
    transcript(),
    line({ ...base, type: 'user', uuid: 'P1', parentUuid: 'L257-d', timestamp: '2026-10-09T12:00:00.000Z', origin: { kind: 'human' }, message: { role: 'user', content: 'Ship it.' } }) +
      todo('T1', 'P1', 'in_progress') +
      line({ ...base, type: 'user', uuid: 'R1', parentUuid: 'T1', timestamp: '2026-10-09T12:00:02.000Z', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't-T1', content: 'Saved.' }] } }),
  );
  await vi.waitFor(() => expect(updates.at(-1)?.tasks).toEqual([{ subject: 'Ship', active: 'Shipping', status: 'in_progress' }]), { timeout: 5000 });

  fs.appendFileSync(transcript(), todo('T2', 'R1', 'completed'));
  await vi.waitFor(() => expect(updates.at(-1)?.tasks).toEqual([{ subject: 'Ship', active: 'Shipping', status: 'completed' }]), { timeout: 5000 });
});

test('a Fork of a Fork finds the Subagent files of the first source', async () => {
  const ids = { source: 'c4a7e000-0000-4000-8000-000000000002', first: 'c4a7e000-0000-4000-8000-000000000003', second: 'c4a7e000-0000-4000-8000-000000000004' };
  const folder = path.join(claudeFolder, 'projects', 'C--work-demo');
  const lines = (id: string, from: string | null): string =>
    [
      { type: 'user', uuid: 'p1', parentUuid: null, timestamp: '2026-10-02T12:40:00.000Z', origin: { kind: 'human' }, message: { role: 'user', content: 'Look around.' } },
      { type: 'assistant', uuid: 'a1', parentUuid: 'p1', timestamp: '2026-10-02T12:40:01.000Z', message: { id: 'm-a1', role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Agent', input: { description: 'Look around', subagent_type: 'Explore', prompt: 'Look.' } }] } },
    ]
      .map((value) => line({ ...value, entrypoint: 'cli', cwd: 'C:\\work\\demo', isSidechain: false, sessionId: id, ...(from === null ? {} : { forkedFrom: { sessionId: from, messageUuid: value.uuid } }) }))
      .join('');
  fs.writeFileSync(path.join(folder, `${ids.source}.jsonl`), lines(ids.source, null));
  fs.writeFileSync(path.join(folder, `${ids.first}.jsonl`), lines(ids.first, ids.source));
  fs.writeFileSync(path.join(folder, `${ids.second}.jsonl`), lines(ids.second, ids.first));
  const subagents = path.join(folder, ids.source, 'subagents');
  fs.mkdirSync(subagents, { recursive: true });
  fs.writeFileSync(path.join(subagents, 'agent-x1.meta.json'), JSON.stringify({ toolUseId: 't1', agentType: 'Explore' }));
  fs.writeFileSync(path.join(subagents, 'agent-x1.jsonl'), line({ type: 'user', uuid: 's1', parentUuid: null, timestamp: '2026-10-02T12:40:02.000Z', isSidechain: true, agentId: 'x1', sessionId: ids.source, message: { role: 'user', content: 'Look.' } }));
  await start();
  expect(list.get(ids.second)?.link).toMatchObject({ kind: 'fork', source: ids.first });
  const updates: ChatUpdate[] = [];
  chats.open(ids.second, (update) => updates.push(update));

  await vi.waitFor(() => expect(updates).toHaveLength(1));
  const turn = updates[0]?.rows.find((row) => row.kind === 'turn');
  const agent = turn?.kind === 'turn' ? turn.work.find((item) => item.kind === 'tool' && item.name === 'Agent') : undefined;
  expect(agent?.kind === 'tool' ? agent.subagent?.agentId : null).toBe('x1');
  expect(updates[0]?.rows.find((row) => row.kind === 'prompt')).toMatchObject({ id: 'p1', copied: true });
});

test('the lines of a running Subagent read the Session at most a few times each second', async () => {
  fs.copyFileSync(fixture, transcript());
  await start();
  const model = await readSession(transcript());
  const reads = vi.fn(async () => model);
  let emit: (event: unknown) => void = () => {};
  const own = openChats({ ...chatFakes(), sessions: list, transcripts: { readSession: reads, subscribe: (listener) => ((emit = listener as (event: unknown) => void), () => {}) } });
  const updates: ChatUpdate[] = [];
  own.open(sessionId, (update) => updates.push(update));
  await vi.waitFor(() => expect(updates).toHaveLength(1));
  vi.useFakeTimers();
  try {
    reads.mockClear();
    for (let index = 0; index < 20; index++) {
      emit({ type: 'lines', file: { path: 'agent-x1.jsonl', kind: 'subagent', projectFolder: 'C--work-demo', sessionId }, from: 0, to: 1, lines: [], customTitles: [], aiTitles: [], queue: [] });
      await vi.advanceTimersByTimeAsync(50);
    }
    await vi.advanceTimersByTimeAsync(1000);
    expect(reads.mock.calls.length).toBeGreaterThan(0);
    expect(reads.mock.calls.length).toBeLessThanOrEqual(3);
  } finally {
    vi.useRealTimers();
    own.close();
  }
});

test('two chats and the tool detail and output of one Session read its transcript once', async () => {
  fs.copyFileSync(fixture, transcript());
  await start();
  const opens = vi.spyOn(fsp, 'open');
  const own = openChats({ ...chatFakes(), sessions: list, transcripts: { readSession: createSessionCache().read, subscribe: watcher.subscribe } });
  try {
    const updates: ChatUpdate[][] = [[], []];
    for (const into of updates) own.open(sessionId, (update) => into.push(update));
    await vi.waitFor(() => expect(updates.map((into) => into.length)).toEqual([1, 1]));
    expect(await own.detail(sessionId, 'no-such-call')).toBeNull();
    expect(await own.output(sessionId, 'no-such-call')).toBeNull();

    expect(opens.mock.calls.filter(([target]) => target === transcript())).toHaveLength(1);
  } finally {
    opens.mockRestore();
    own.close();
  }
});

test('a chat with its own Transcript view keeps it when the Session gets another view, and its own change reaches no other chat', async () => {
  fs.copyFileSync(fixture, transcript());
  await start();
  const named = namingChats(chats, { want: () => {} } as unknown as MadeNames);
  const views: Record<string, ChatUpdate[]> = { shared: [], own: [], first: [] };
  const last = (): unknown[] => Object.values(views).map((updates) => updates.at(-1)?.view);
  named.open(sessionId, (update) => views.shared?.push(update));
  const own = named.open(sessionId, (update) => views.own?.push(update), { view: 'verbose' });
  named.open(sessionId, (update) => views.first?.push(update), { view: undefined });
  await vi.waitFor(() => expect(last()).toEqual(['normal', 'verbose', 'normal']));
  named.view(sessionId, 'thinking');
  expect(last()).toEqual(['thinking', 'verbose', 'normal']);
  own.view('normal');
  expect(last()).toEqual(['thinking', 'normal', 'normal']);
});
