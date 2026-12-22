import fs from 'node:fs';
import type { NewHarnessEvent } from '../harness-events.ts';
import os from 'node:os';
import path from 'node:path';
import { wholeMinute } from '@harness/protocol/usage';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { migrations } from '../migrations.ts';
import { openSessionList, type CoreSessionList } from '../sessions/session-list.ts';
import { openSideStore, type SideStore } from '../side-store.ts';
import { watchTranscripts, type TranscriptWatcher } from '../transcript/watcher.ts';
import { costOf, modelFacts } from './prices.ts';
import { openUsageRecord, type FillProgress, type UsageRecord } from './usage-record.ts';

const id = (n: number): string => `5e55a0f1-0000-4000-8000-${String(n).padStart(12, '0')}`;

let tmp: string;
let claudeFolder: string;
let appData: string;
let store: SideStore;
let events: Array<NewHarnessEvent>;
const running: Array<{ watcher: TranscriptWatcher; sessions: CoreSessionList; record: UsageRecord }> = [];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-usage-'));
  claudeFolder = path.join(tmp, 'claude');
  appData = path.join(tmp, 'app-data');
  fs.mkdirSync(path.join(claudeFolder, 'projects'), { recursive: true });
  store = openSideStore(path.join(tmp, 'data'), migrations);
  events = [];
});

afterEach(async () => {
  await stop();
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

type StartOptions = { device?: string; folder?: string; onProgress?: (progress: FillProgress, record: UsageRecord) => void; isRunning?: () => boolean; now?: () => number; fillWorker?: URL };

function open({ device = 'PC-1', folder = claudeFolder, onProgress, isRunning = () => false, now = Date.now, fillWorker }: StartOptions = {}): UsageRecord {
  const watcher = watchTranscripts({ claudeFolder: folder, db: store.db });
  const sessions = openSessionList({ claudeFolder: folder, db: store.db, transcripts: watcher, device });
  const record = openUsageRecord({ db: store.db, transcripts: watcher, sessions, device, claudeFolder: folder, appDataFolder: appData, events: { emit: (event) => events.push(event) }, running: () => isRunning(), now: () => now(), ...(fillWorker === undefined ? {} : { fillWorker }) });
  if (onProgress !== undefined) record.subscribe((progress) => onProgress(progress, record));
  running.push({ watcher, sessions, record });
  return record;
}

async function start(options: StartOptions | string = {}): Promise<UsageRecord> {
  const record = open(typeof options === 'string' ? { device: options } : options);
  const last = running.at(-1);
  await last?.watcher.ready;
  await last?.sessions.ready;
  await record.ready;
  return record;
}

async function stop(): Promise<void> {
  for (const { watcher, sessions, record } of running.splice(0)) {
    await record.close();
    await sessions.close();
    await watcher.close();
  }
}

async function startAfter(write: () => void, device?: string): Promise<UsageRecord> {
  await start(device);
  await stop();
  write();
  return start(device);
}

type Line = Record<string, unknown>;

const at = (second: number): string => new Date(Date.UTC(2026, 9, 20, 12, 0, second)).toISOString();
const time = (second: number): number => Date.parse(at(second));

const transcriptPath = (sessionId: string): string => path.join(claudeFolder, 'projects', 'C--work-demo', `${sessionId}.jsonl`);

function writeLines(file: string, lines: readonly Line[]): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
  return file;
}

const message = (uuid: string, parentUuid: string | null, second: number, extra: Line): Line => ({
  parentUuid,
  isSidechain: false,
  uuid,
  timestamp: at(second),
  entrypoint: 'cli',
  cwd: 'C:\\work\\demo',
  version: '2.1.316',
  ...extra,
});

const prompt = (uuid: string, parentUuid: string | null, second: number, text: string): Line =>
  message(uuid, parentUuid, second, { type: 'user', message: { role: 'user', content: text }, origin: { kind: 'human' }, promptSource: 'typed' });

type Counts = { input?: number; output?: number; cacheRead?: number; write5m?: number; write1h?: number; webSearches?: number };

const usage = ({ input = 0, output = 0, cacheRead = 0, write5m = 0, write1h = 0, webSearches = 0 }: Counts, speed = 'standard'): Line => ({
  input_tokens: input,
  cache_creation_input_tokens: write5m + write1h,
  cache_read_input_tokens: cacheRead,
  output_tokens: output,
  server_tool_use: { web_search_requests: webSearches, web_fetch_requests: 0 },
  service_tier: 'standard',
  cache_creation: { ephemeral_1h_input_tokens: write1h, ephemeral_5m_input_tokens: write5m },
  speed,
});

type ReplyOptions = { model?: string; effort?: string; speed?: string; stop?: string; entrypoint?: string };

const reply = (uuid: string, parentUuid: string, second: number, messageId: string, block: Line, counts: Counts, { model = 'claude-opus-5-5', effort = 'high', speed, stop, entrypoint = 'cli' }: ReplyOptions = {}): Line =>
  message(uuid, parentUuid, second, {
    type: 'assistant',
    requestId: `req-${messageId}`,
    effort,
    entrypoint,
    message: { model, id: messageId, type: 'message', role: 'assistant', content: [block], stop_reason: stop ?? null, usage: usage(counts, speed) },
  });

const text = (value: string): Line => ({ type: 'text', text: value });
const thinking = (value: string): Line => ({ type: 'thinking', thinking: value, signature: 'made-up' });
const toolUse = (toolUseId: string, name: string, input: Line = {}): Line => ({ type: 'tool_use', id: toolUseId, name, input });

const toolResult = (uuid: string, parentUuid: string, second: number, toolUseId: string, toolUseResult?: Line): Line =>
  message(uuid, parentUuid, second, {
    type: 'user',
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: toolUseId, content: 'Done.' }] },
    ...(toolUseResult === undefined ? {} : { toolUseResult }),
  });

const toolCallsOf = (record: UsageRecord, sessionId: string): Record<string, string[]> =>
  Object.fromEntries(record.rows(sessionId).replies.map((row) => [row.messageId, row.toolCalls]));

test('a reply over several lines counts once, with the facts of its line with the highest counts', async () => {
  const record = await startAfter(() =>
    writeLines(transcriptPath(id(1)), [
      prompt('p1', null, 0, 'Explain the plan.'),
      reply('r1', 'p1', 2, 'msg-1', thinking('Some thought.'), { input: 3, output: 12, cacheRead: 2000, write5m: 100, write1h: 400 }),
      reply('r2', 'r1', 3, 'msg-1', text('Part one.'), { input: 3, output: 12, cacheRead: 2000, write5m: 100, write1h: 400 }),
      reply('r3', 'r2', 4, 'msg-1', text('Part two.'), { input: 3, output: 150, cacheRead: 2000, write5m: 100, write1h: 400, webSearches: 2 }, { effort: 'max', speed: 'fast' }),
    ]),
  );

  expect(record.rows(id(1)).replies).toEqual([
    {
      messageId: 'msg-1',
      agentId: null,
      agentType: null,
      device: 'PC-1',
      time: time(4),
      model: 'claude-opus-5-5',
      effort: 'max',
      speed: 'fast',
      input: 3,
      output: 150,
      cacheRead: 2000,
      cacheWrite5m: 100,
      cacheWrite1h: 400,
      webSearches: 2,
      toolCalls: [],
      linesAdded: 0,
      linesRemoved: 0,
    },
  ]);
});

test('a Reply keeps the names of its tool calls from all its lines, MCP tools by full name', async () => {
  const record = await startAfter(() =>
    writeLines(transcriptPath(id(1)), [
      prompt('p1', null, 0, 'Look around.'),
      reply('r1', 'p1', 1, 'msg-1', text('Two calls.'), { output: 5 }),
      reply('r2', 'r1', 1, 'msg-1', toolUse('call-1', 'Read', { file_path: 'C:\\work\\demo\\a.txt' }), { output: 9 }),
      reply('r3', 'r2', 1, 'msg-1', toolUse('call-2', 'mcp__made_up_server__list_items'), { output: 20 }),
      toolResult('t1', 'r2', 2, 'call-1'),
      toolResult('t2', 'r3', 2, 'call-2'),
      reply('r4', 't2', 3, 'msg-2', toolUse('call-3', 'Bash', { command: 'dir' }), { output: 7 }),
      toolResult('t3', 'r4', 4, 'call-3'),
      reply('r5', 't3', 5, 'msg-3', text('All done.'), { output: 4 }),
    ]),
  );

  expect(toolCallsOf(record, id(1))).toEqual({ 'msg-1': ['Read', 'mcp__made_up_server__list_items'], 'msg-2': ['Bash'], 'msg-3': [] });
});

const subagentPath = (sessionId: string, agentId: string): string => path.join(claudeFolder, 'projects', 'C--work-demo', sessionId, 'subagents', `agent-${agentId}.jsonl`);

function writeMeta(sessionId: string, agentId: string, meta: Line): void {
  const file = subagentPath(sessionId, agentId).replace(/\.jsonl$/, '.meta.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(meta));
}

const sidechain = (line: Line, agentId: string): Line => ({ ...line, isSidechain: true, agentId });

const agentsOf = (record: UsageRecord, sessionId: string): Record<string, [string | null, string | null]> =>
  Object.fromEntries(record.rows(sessionId).replies.map((row) => [row.messageId, [row.agentId, row.agentType]]));

test('the replies of each Subagent file count under its Session, with the Subagent file and its agent type', async () => {
  const record = await startAfter(() => {
    writeLines(transcriptPath(id(1)), [
      prompt('p1', null, 0, 'Find the file.'),
      reply('r1', 'p1', 1, 'msg-1', toolUse('call-a', 'Agent', { subagent_type: 'Explore', prompt: 'Find it.' }), { output: 30 }),
      toolResult('t1', 'r1', 9, 'call-a', { agentId: 'a1', status: 'completed' }),
      reply('r2', 't1', 10, 'msg-2', text('Found it.'), { output: 8 }),
    ]);
    writeMeta(id(1), 'a1', { agentType: 'Explore', description: 'Find the file', toolUseId: 'call-a' });
    writeLines(subagentPath(id(1), 'a1'), [
      sidechain(message('s1', null, 2, { type: 'user', message: { role: 'user', content: 'Find it.' } }), 'a1'),
      sidechain(reply('s2', 's1', 3, 'msg-s1', thinking('Where?'), { output: 6 }), 'a1'),
      sidechain(reply('s3', 's2', 4, 'msg-s1', toolUse('call-s', 'Glob', { pattern: '*.txt' }), { output: 40 }), 'a1'),
      sidechain(toolResult('s4', 's3', 5, 'call-s'), 'a1'),
      sidechain(reply('s5', 's4', 6, 'msg-s2', text('It is a.txt.'), { output: 11 }), 'a1'),
    ]);
    writeLines(subagentPath(id(1), 'a2'), [sidechain(reply('u1', 'x', 7, 'msg-u1', text('No meta file.'), { output: 3 }), 'a2')]);
  });

  expect(agentsOf(record, id(1))).toEqual({
    'msg-1': [null, null],
    'msg-2': [null, null],
    'msg-s1': ['a1', 'Explore'],
    'msg-s2': ['a1', 'Explore'],
    'msg-u1': ['a2', null],
  });
  expect(toolCallsOf(record, id(1))).toMatchObject({ 'msg-1': ['Agent'], 'msg-s1': ['Glob'] });
  expect(record.rows(id(1)).replies.find((row) => row.messageId === 'msg-s1')?.output).toBe(40);
});

test('the replies of a Subagent file get its agent type also when its .meta.json comes after its first lines', async () => {
  writeLines(transcriptPath(id(1)), [prompt('p1', null, 0, 'Start.')]);
  const record = await start();

  writeLines(subagentPath(id(1), 'a1'), [sidechain(reply('s1', 'x', 1, 'msg-s1', text('An early line.'), { output: 2 }), 'a1')]);
  await vi.waitFor(() => expect(agentsOf(record, id(1))).toEqual({ 'msg-s1': ['a1', null] }));

  writeMeta(id(1), 'a1', { agentType: 'Plan', description: 'Plan it', toolUseId: 'call-a' });
  await vi.waitFor(() => expect(agentsOf(record, id(1))).toEqual({ 'msg-s1': ['a1', 'Plan'] }));
});

const outputsOf = (record: UsageRecord, sessionId: string): Record<string, number> =>
  Object.fromEntries(record.rows(sessionId).replies.map((row) => [row.messageId, row.output]));

test('a reply that a copy carries into a second transcript counts once, under the Session where it came first', async () => {
  const source = [
    prompt('p1', null, 0, 'Start here.'),
    reply('r1', 'p1', 1, 'msg-1', thinking('Hmm.'), { input: 4, output: 10 }),
    reply('r2', 'r1', 2, 'msg-1', text('Started.'), { input: 4, output: 50 }),
  ];
  await startAfter(() => writeLines(transcriptPath(id(2)), source));
  await stop();

  writeLines(transcriptPath(id(1)), [
    ...source.map((line) => ({ ...line, uuid: `copy-${String(line.uuid)}`, parentUuid: line.parentUuid === null ? null : `copy-${String(line.parentUuid)}` })),
    prompt('p2', 'copy-r2', 3, 'Go on in the copy.'),
    reply('r3', 'p2', 4, 'msg-3', text('Went on.'), { input: 4, output: 7 }),
  ]);
  const record = await start();

  expect(outputsOf(record, id(2))).toEqual({ 'msg-1': 50 });
  expect(outputsOf(record, id(1))).toEqual({ 'msg-3': 7 });
});

test('replies on side paths count, because they ran', async () => {
  const record = await startAfter(() =>
    writeLines(transcriptPath(id(1)), [
      prompt('p1', null, 0, 'First try.'),
      reply('r1', 'p1', 1, 'msg-1', text('An answer that you rewound.'), { output: 12 }),
      prompt('p2', null, 2, 'Second try.'),
      reply('r2', 'p2', 3, 'msg-2', text('The answer that you kept.'), { output: 9 }),
      { type: 'last-prompt', leafUuid: 'r2', sessionId: id(1) },
    ]),
  );

  expect(outputsOf(record, id(1))).toEqual({ 'msg-1': 12, 'msg-2': 9 });
});

test('replies of the model <synthetic> add no Usage', async () => {
  const record = await startAfter(() =>
    writeLines(transcriptPath(id(1)), [
      prompt('p1', null, 0, 'Do the thing.'),
      reply('r1', 'p1', 1, 'msg-1', text('Doing it.'), { input: 5, output: 20 }),
      message('i1', 'r1', 2, { type: 'user', message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] } }),
      reply('r2', 'i1', 3, 'msg-synthetic', text('No response requested.'), { input: 0, output: 0 }, { model: '<synthetic>' }),
    ]),
  );

  expect(outputsOf(record, id(1))).toEqual({ 'msg-1': 20 });
});

const linesOf = (record: UsageRecord, sessionId: string): Record<string, [number, number]> =>
  Object.fromEntries(record.rows(sessionId).replies.map((row) => [row.messageId, [row.linesAdded, row.linesRemoved]]));

const hunk = (lines: string[]): Line => ({ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines });

test('the lines added and removed come from the structuredPatch of each Edit and Write result, Subagents included, and a new file counts all its lines as added', async () => {
  const record = await startAfter(() => {
    writeLines(transcriptPath(id(1)), [
      prompt('p1', null, 0, 'Change the files.'),
      reply('r1', 'p1', 1, 'msg-1', toolUse('call-e', 'Edit', { file_path: 'C:\\work\\demo\\a.txt' }), { output: 10 }),
      reply('r2', 'r1', 1, 'msg-1', toolUse('call-w', 'Write', { file_path: 'C:\\work\\demo\\b.txt' }), { output: 20 }),
      toolResult('t1', 'r1', 2, 'call-e', {
        filePath: 'C:\\work\\demo\\a.txt',
        oldString: 'b',
        newString: 'B',
        originalFile: 'a\nb\nc\n',
        structuredPatch: [hunk([' a', '-b', '+B', '+B2', '+B3', ' c']), hunk(['-x', '-y', '+z', '\ No newline at end of file'])],
        userModified: false,
        replaceAll: false,
      }),
      toolResult('t2', 'r2', 2, 'call-w', {
        type: 'update',
        filePath: 'C:\\work\\demo\\b.txt',
        content: 'new 1\nnew 2\nsame\n',
        structuredPatch: [hunk(['-old 1', '-old 2', '+new 1', '+new 2', ' same'])],
        originalFile: 'old 1\nold 2\nsame\n',
      }),
      reply('r3', 't2', 3, 'msg-2', toolUse('call-c', 'Write', { file_path: 'C:\\work\\demo\\new.txt' }), { output: 30 }),
      toolResult('t3', 'r3', 4, 'call-c', { type: 'create', filePath: 'C:\\work\\demo\\new.txt', content: 'line 1\nline 2\nline 3\n', structuredPatch: [], originalFile: null }),
      reply('r4', 't3', 5, 'msg-3', toolUse('call-n', 'Write', { file_path: 'C:\\work\\demo\\short.txt' }), { output: 5 }),
      toolResult('t4', 'r4', 6, 'call-n', { type: 'create', filePath: 'C:\\work\\demo\\short.txt', content: 'one\ntwo', structuredPatch: [], originalFile: null }),
    ]);
    writeLines(subagentPath(id(1), 'a1'), [
      sidechain(reply('s1', 'x', 7, 'msg-s1', toolUse('call-s', 'Edit', { file_path: 'C:\\work\\demo\\c.txt' }), { output: 8 }), 'a1'),
      sidechain(toolResult('s2', 's1', 8, 'call-s', { filePath: 'C:\\work\\demo\\c.txt', structuredPatch: [hunk(['+one', '+two', ' three'])] }), 'a1'),
    ]);
  });

  expect(linesOf(record, id(1))).toEqual({ 'msg-1': [6, 5], 'msg-2': [3, 0], 'msg-3': [2, 0], 'msg-s1': [2, 0] });
});

test('the record keeps a Prompt row for each of your Prompts, by the rule of the transcript reader', async () => {
  const record = await startAfter(
    () => {
      writeLines(transcriptPath(id(1)), [
        prompt('p1', null, 0, 'Please look.'),
        reply('r1', 'p1', 1, 'msg-1', toolUse('call-1', 'Read'), { output: 5 }),
        toolResult('t1', 'r1', 2, 'call-1'),
        message('m1', 't1', 3, { type: 'user', isMeta: true, message: { role: 'user', content: 'Injected text.' } }),
        message('n1', 'm1', 4, { type: 'user', origin: { kind: 'task-notification' }, message: { role: 'user', content: '<task-notification>Done.</task-notification>' } }),
        message('c1', 'n1', 5, { type: 'user', message: { role: 'user', content: '<command-name>/model</command-name>' } }),
        { ...prompt('p2', 'c1', 6, 'And this.'), promptSource: 'queued' },
      ]);
      writeLines(subagentPath(id(1), 'a1'), [sidechain(prompt('s1', null, 7, 'A copy in a Subagent file.'), 'a1')]);
    },
    'PC-7',
  );

  expect(record.rows(id(1)).prompts).toEqual([
    { time: time(0), device: 'PC-7' },
    { time: time(6), device: 'PC-7' },
  ]);
});

const compaction = (uuid: string, logicalParentUuid: string, second: number, trigger: string): Line =>
  message(uuid, null, second, { type: 'system', subtype: 'compact_boundary', content: 'Conversation compacted', logicalParentUuid, compactMetadata: { trigger, preTokens: 50000 } });

test('the record keeps a Compaction row for each compact_boundary line, manual or auto, Subagents included', async () => {
  const record = await startAfter(() => {
    writeLines(transcriptPath(id(1)), [
      prompt('p1', null, 0, 'Work a lot.'),
      reply('r1', 'p1', 1, 'msg-1', text('Worked.'), { output: 5 }),
      compaction('k1', 'r1', 2, 'manual'),
      message('k2', 'k1', 3, { type: 'user', isCompactSummary: true, message: { role: 'user', content: 'The summary.' } }),
      prompt('p2', 'k2', 4, 'Work more.'),
      reply('r2', 'p2', 5, 'msg-2', text('Worked more.'), { output: 5 }),
      compaction('k3', 'r2', 6, 'auto'),
    ]);
    writeLines(subagentPath(id(1), 'a1'), [sidechain(compaction('s1', 'x', 8, 'auto'), 'a1')]);
  });

  expect(record.rows(id(1)).compactions).toEqual([
    { time: time(2), trigger: 'manual', device: 'PC-1' },
    { time: time(6), trigger: 'auto', device: 'PC-1' },
    { time: time(8), trigger: 'auto', device: 'PC-1' },
  ]);
});

const apiError = (uuid: string, parentUuid: string, second: number, error: string, extra: Line = {}): Line =>
  message(uuid, parentUuid, second, {
    type: 'assistant',
    isApiErrorMessage: true,
    error,
    message: { model: '<synthetic>', id: `msg-${uuid}`, type: 'message', role: 'assistant', content: [text('API Error.')], stop_reason: 'stop_sequence', usage: usage({}) },
    ...extra,
  });

test('the record keeps an API error row for each API error line, with its error kind and whether it is a Limit hit', async () => {
  const record = await startAfter(() => {
    writeLines(transcriptPath(id(1)), [
      prompt('p1', null, 0, 'Try now.'),
      apiError('e1', 'p1', 1, 'rate_limit', {
        apiErrorStatus: 429,
        quotaLimits: { status: 'rejected', rateLimitType: 'five_hour', resetsAt: 1792512000, overageStatus: 'rejected', isUsingOverage: false },
      }),
      prompt('p2', 'e1', 2, 'Try again.'),
      apiError('e2', 'p2', 3, 'server_error', { apiErrorStatus: 500 }),
    ]);
    writeLines(subagentPath(id(1), 'a1'), [sidechain(apiError('s1', 'x', 4, 'unknown'), 'a1')]);
  });

  expect(record.rows(id(1)).apiErrors).toEqual([
    { time: time(1), error: 'rate_limit', limitHit: true, device: 'PC-1' },
    { time: time(3), error: 'server_error', limitHit: false, device: 'PC-1' },
    { time: time(4), error: 'unknown', limitHit: false, device: 'PC-1' },
  ]);
  expect(record.rows(id(1)).replies).toEqual([]);
});

test('a Session row keeps the Session ID, the latest Session name, the Project, the Origin, the Device, and the start time, and a rename and a /cd update it', async () => {
  const file = transcriptPath(id(1));
  const record = await startAfter(() => writeLines(file, [prompt('p1', null, 3, 'Plan the trip.'), reply('r1', 'p1', 4, 'msg-1', text('Planned.'), { output: 5 })]), 'PC-3');

  expect(record.rows(id(1)).session).toEqual({ sessionId: id(1), name: 'Plan the trip.', project: 'C:\\work\\demo', origin: 'cli', device: 'PC-3', started: time(3) });

  writeLines(file, [
    { type: 'custom-title', customTitle: 'Trip plan', sessionId: id(1) },
    { type: 'relocated', relocatedCwd: 'C:\\work\\other', sessionId: id(1) },
  ]);

  await vi.waitFor(() => expect(record.rows(id(1)).session).toEqual({ sessionId: id(1), name: 'Trip plan', project: 'C:\\work\\other', origin: 'cli', device: 'PC-3', started: time(3) }));
});

test('the record writes a Session row for each Session that the Session list already knows when the record opens', async () => {
  writeLines(transcriptPath(id(1)), [prompt('p1', null, 0, 'An older Session.')]);
  const watcher = watchTranscripts({ claudeFolder, db: store.db });
  const sessions = openSessionList({ claudeFolder, db: store.db, transcripts: watcher, device: 'PC-1' });
  await watcher.ready;
  await sessions.ready;
  await sessions.close();
  await watcher.close();

  const record = await start();

  expect(record.rows(id(1)).session).toMatchObject({ sessionId: id(1), name: 'An older Session.', started: time(0) });
});

test('a new line reaches the record in less than 1 s', async () => {
  const file = writeLines(transcriptPath(id(1)), [prompt('p1', null, 0, 'Hello.')]);
  const record = await start();

  const appended = performance.now();
  writeLines(file, [reply('r1', 'p1', 1, 'msg-1', text('Hi.'), { output: 3 })]);
  await vi.waitFor(() => expect(record.rows(id(1)).replies).toHaveLength(1), { timeout: 2000, interval: 5 });

  expect(performance.now() - appended).toBeLessThan(1000);
});

test('at each start, the record reads the new lines of each transcript that changed while the Harness was off', async () => {
  const file = transcriptPath(id(1));
  await startAfter(() => writeLines(file, [prompt('p1', null, 0, 'First.'), reply('r1', 'p1', 1, 'msg-1', text('One.'), { output: 3 })]));
  await stop();

  writeLines(file, [prompt('p2', 'r1', 2, 'Second.'), reply('r2', 'p2', 3, 'msg-2', text('Two.'), { output: 4 })]);
  const record = await start();

  expect(outputsOf(record, id(1))).toEqual({ 'msg-1': 3, 'msg-2': 4 });
  expect(record.rows(id(1)).prompts.map((row) => row.time)).toEqual([time(0), time(2)]);
});

const workedSession = (): Line[] => [
  prompt('p1', null, 0, 'Edit it.'),
  reply('r1', 'p1', 1, 'msg-1', thinking('A plan.'), { input: 2, output: 10, cacheRead: 300 }),
  reply('r2', 'r1', 2, 'msg-1', toolUse('call-e', 'Edit', { file_path: 'C:\\work\\demo\\a.txt' }), { input: 2, output: 30, cacheRead: 300 }),
  toolResult('t1', 'r2', 3, 'call-e', { filePath: 'C:\\work\\demo\\a.txt', structuredPatch: [hunk(['-a', '+b', '+c'])] }),
  compaction('k1', 't1', 4, 'auto'),
  apiError('e1', 'k1', 5, 'server_error'),
];

test('a line that the record reads twice changes no count', async () => {
  const file = transcriptPath(id(1));
  const first = await startAfter(() => writeLines(file, [...workedSession(), { type: 'made-up-padding', text: 'x'.repeat(2000) }]));
  const before = first.rows(id(1));
  await stop();

  fs.writeFileSync(file, '');
  writeLines(file, [...workedSession(), prompt('p2', 'e1', 6, 'Only in the shorter file.')]);
  const record = await start();

  expect(record.rows(id(1))).toEqual({ ...before, prompts: [...before.prompts, { time: time(6), device: 'PC-1' }] });
  expect(before.replies).toEqual([expect.objectContaining({ messageId: 'msg-1', output: 30, toolCalls: ['Edit'], linesAdded: 2, linesRemoved: 1 })]);
});

test('a Delete keeps every record row of the Session, also its Session row with the name, so no count changes when a transcript goes', async () => {
  const file = transcriptPath(id(1));
  const record = await startAfter(() => {
    writeLines(file, workedSession());
    writeLines(subagentPath(id(1), 'a1'), [sidechain(reply('s1', 'x', 7, 'msg-s1', text('From a Subagent.'), { output: 6 }), 'a1')]);
  });
  const before = record.rows(id(1));
  expect(before.session?.name).toBe('Edit it.');
  expect(before.replies.map((row) => row.messageId)).toEqual(['msg-1', 'msg-s1']);

  fs.rmSync(path.join(path.dirname(file), id(1)), { recursive: true });
  fs.rmSync(file);
  await vi.waitFor(() => expect(running[0]?.sessions.list()).toEqual([]));

  expect(record.rows(id(1))).toEqual(before);
  await stop();
  expect((await start()).rows(id(1))).toEqual(before);
});

function writeTwoSessions(): void {
  writeLines(transcriptPath(id(1)), workedSession());
  writeMeta(id(1), 'a1', { agentType: 'Explore' });
  writeLines(subagentPath(id(1), 'a1'), [sidechain(reply('s1', 'x', 7, 'msg-s1', text('From a Subagent.'), { output: 6 }), 'a1')]);
  writeLines(transcriptPath(id(2)), [prompt('q1', null, 8, 'Second Session.'), reply('q2', 'q1', 9, 'msg-2', text('Hello.'), { output: 4 })]);
}

test('at the first start, a worker thread fills the record from all transcripts and their Subagent files by the same rules, and reports its progress', async () => {
  writeTwoSessions();
  const progress: FillProgress[] = [];
  const grown: number[][] = [];

  const record = await start({
    onProgress: (step, current) => {
      progress.push(step);
      grown.push([current.rows(id(1)).replies.length, current.rows(id(2)).replies.length]);
    },
  });

  expect(agentsOf(record, id(1))).toEqual({ 'msg-1': [null, null], 'msg-s1': ['a1', 'Explore'] });
  expect(record.rows(id(1)).replies[0]).toMatchObject({ output: 30, toolCalls: ['Edit'], linesAdded: 2, linesRemoved: 1 });
  expect(record.rows(id(1))).toMatchObject({ prompts: [{ time: time(0) }], compactions: [{ trigger: 'auto' }], apiErrors: [{ error: 'server_error' }] });
  expect(outputsOf(record, id(2))).toEqual({ 'msg-2': 4 });
  expect(progress).toEqual([
    { filling: true, done: 0, total: 2 },
    { filling: true, done: 1, total: 2 },
    { filling: true, done: 2, total: 2 },
    { filling: false, done: 2, total: 2 },
  ]);
  expect(grown.slice(1, 3)).toEqual([
    [2, 0],
    [2, 1],
  ]);
  expect(record.progress()).toEqual({ filling: false, done: 2, total: 2 });
});

test('a later start fills nothing again', async () => {
  await start();
  await stop();
  writeTwoSessions();
  const progress: FillProgress[] = [];

  const record = await start({ onProgress: (step) => progress.push(step) });

  expect(progress).toEqual([]);
  expect(record.progress()).toEqual({ filling: false, done: 0, total: 0 });
  expect(outputsOf(record, id(2))).toEqual({ 'msg-2': 4 });
});

test('a restart during the fill loses no row and counts no reply twice', async () => {
  for (let n = 1; n <= 30; n++) {
    writeLines(transcriptPath(id(n)), [prompt(`p${n}`, null, 0, 'Hello.'), reply(`r${n}a`, `p${n}`, 1, `msg-${n}`, thinking('Hmm.'), { output: 0 }), reply(`r${n}b`, `r${n}a`, 2, `msg-${n}`, text('Hi.'), { output: n })]);
  }
  let stopped: Promise<void> | undefined;
  const first = open({ onProgress: (step, record) => (stopped ??= step.done === 3 ? record.close() : undefined) });
  await first.ready;
  await stopped;
  expect(first.progress().done).toBeLessThan(30);
  await stop();

  const record = await start();

  const outputs = Array.from({ length: 30 }, (_, index) => outputsOf(record, id(index + 1)));
  expect(outputs).toEqual(Array.from({ length: 30 }, (_, index) => ({ [`msg-${index + 1}`]: index + 1 })));
  expect(Array.from({ length: 30 }, (_, index) => record.rows(id(index + 1)).prompts.length)).toEqual(Array.from({ length: 30 }, () => 1));
});

function writeHistory(content: string): string {
  const file = path.join(appData, 'plan-usage-history.json');
  fs.mkdirSync(appData, { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}

test('the fill reads plan-usage-history.json one time: each sample gives a 5-hour and a weekly Limit reading from the app history, and the file stays unchanged', async () => {
  const content = JSON.stringify({ version: 1, samples: [{ t: 1000, org: 'org-1', u: { fh: 12, sd: 3 } }, { t: 301000, org: 'org-1', u: { fh: 40.5, sd: 4 }, extra: true }] });
  const file = writeHistory(content);

  const record = await start('PC-5');

  const reading = { resetsAt: null, source: 'app-history', device: 'PC-5' };
  expect(record.limitReadings()).toEqual([
    { ...reading, limit: 'five_hour', percent: 12, asOf: 1000 },
    { ...reading, limit: 'seven_day', percent: 3, asOf: 1000 },
    { ...reading, limit: 'five_hour', percent: 40.5, asOf: 301000 },
    { ...reading, limit: 'seven_day', percent: 4, asOf: 301000 },
  ]);
  expect(fs.readFileSync(file, 'utf8')).toBe(content);
  expect(events).toEqual([]);

  writeHistory(JSON.stringify({ version: 1, samples: [{ t: 601000, org: 'org-1', u: { fh: 50, sd: 5 } }] }));
  await stop();
  expect((await start()).limitReadings()).toHaveLength(4);
});

test('a missing plan-usage-history.json gives an empty Limit history, and a changed format gives an empty Limit history and the Harness event of a changed file format', async () => {
  expect((await start()).limitReadings()).toEqual([]);
  expect(events).toEqual([]);
  await stop();

  writeHistory(JSON.stringify({ version: 2, samples: [{ t: 1000, org: 'org-1', usage: { five: 12 } }] }));
  const record = await start({ folder: path.join(tmp, 'other-claude') });

  expect(record.limitReadings()).toEqual([]);
  expect(events).toEqual([{ kind: 'format-changed', format: 'plan-usage-history', detail: expect.any(String) }]);
});

const bytes = (lines: readonly Line[]): number => Buffer.byteLength(lines.map((line) => `${JSON.stringify(line)}\n`).join(''));

const importedLines = (): Line[] => [prompt('p1', null, 0, 'Ran on another PC.'), reply('r1', 'p1', 1, 'msg-1', text('Old reply.'), { output: 9 })];
const newLines = (): Line[] => [prompt('p2', 'r1', 5, 'New here.'), reply('r2', 'p2', 6, 'msg-2', text('New reply.'), { output: 3 })];

test('the record skips the replies of a transcript up to a byte size, and counts the lines after it', async () => {
  const file = transcriptPath(id(1));
  const first = await start();
  first.skip(file, bytes(importedLines()));
  await stop();

  writeLines(file, [...importedLines(), ...newLines()]);
  const record = await start();

  expect(outputsOf(record, id(1))).toEqual({ 'msg-2': 3 });
  expect(record.rows(id(1)).prompts).toEqual([{ time: time(5), device: 'PC-1' }]);
});

test('the fill skips the replies of a transcript up to its byte size too', async () => {
  const file = transcriptPath(id(1));
  (await start({ folder: path.join(tmp, 'other-claude') })).skip(file, bytes(importedLines()));
  await stop();
  writeLines(file, [...importedLines(), ...newLines()]);

  const record = await start();

  expect(outputsOf(record, id(1))).toEqual({ 'msg-2': 3 });
});

test('the record gives the date before which its CLI data is partial: the oldest change time of a CLI transcript at the fill', async () => {
  const day = (date: string): Date => new Date(`${date}T08:00:00Z`);
  const old = writeLines(transcriptPath(id(1)), [prompt('p1', null, 0, 'Old CLI.')]);
  const newer = writeLines(transcriptPath(id(2)), [prompt('p1', null, 0, 'New CLI.')]);
  const app = writeLines(transcriptPath(id(3)), [{ ...prompt('p1', null, 0, 'App.'), entrypoint: 'claude-desktop' }]);
  fs.utimesSync(old, day('2026-09-29'), day('2026-09-29'));
  fs.utimesSync(newer, day('2026-10-20'), day('2026-10-20'));
  fs.utimesSync(app, day('2026-07-12'), day('2026-07-12'));

  expect((await start()).partialBefore()).toBe(day('2026-09-29').getTime());
  await stop();
  fs.rmSync(old);
  expect((await start()).partialBefore()).toBe(day('2026-09-29').getTime());
});

const turnDuration = (uuid: string, parentUuid: string, second: number, durationMs: number): Line =>
  message(uuid, parentUuid, second, { type: 'system', subtype: 'turn_duration', durationMs, content: '' });

const app = (line: Line): Line => ({ ...line, entrypoint: 'claude-desktop' });
const interrupt = (uuid: string, parentUuid: string, second: number): Line =>
  message(uuid, parentUuid, second, { type: 'user', message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] } });

test('in CLI transcripts, the turn_duration lines give the Turn times, and the work time of a Session is their sum', async () => {
  const record = await startAfter(() =>
    writeLines(transcriptPath(id(1)), [
      prompt('p1', null, 0, 'One.'),
      reply('r1', 'p1', 5, 'msg-1', text('A.'), { output: 1 }, { stop: 'end_turn' }),
      turnDuration('d1', 'r1', 6, 5000),
      prompt('p2', 'd1', 100, 'Two.'),
      reply('r2', 'p2', 130, 'msg-2', text('B.'), { output: 1 }, { stop: 'end_turn' }),
      turnDuration('d2', 'r2', 131, 31000),
    ]),
  );

  expect(record.totals(id(1)).workMs).toBe(36000);
});

test('in app and sdk-ts transcripts, a Turn runs from its first line to its end line, and a Turn with no end ends at its last line before the next Prompt', async () => {
  const appReply = (uuid: string, parentUuid: string, second: number, messageId: string, stop?: string): Line =>
    reply(uuid, parentUuid, second, messageId, text('Reply.'), { output: 1 }, { stop, entrypoint: 'claude-desktop' });
  const record = await startAfter(() => {
    writeLines(transcriptPath(id(1)), [
      app(prompt('p1', null, 0, 'End turn.')),
      appReply('r1', 'p1', 10, 'msg-1', 'end_turn'),
      app(prompt('p2', 'r1', 20, 'Stop sequence.')),
      appReply('r2', 'p2', 25, 'msg-2', 'stop_sequence'),
      app(prompt('p3', 'r2', 30, 'API error.')),
      app(apiError('e3', 'p3', 33, 'server_error')),
      app(prompt('p4', 'e3', 40, 'Esc.')),
      appReply('r4', 'p4', 42, 'msg-4'),
      app(interrupt('i4', 'r4', 47)),
      app(prompt('p5', 'i4', 50, 'Cut off.')),
      appReply('r5', 'p5', 52, 'msg-5'),
      app(prompt('p6', 'r5', 60, 'After the cut-off.')),
      appReply('r6', 'p6', 61, 'msg-6', 'end_turn'),
    ]);
    writeLines(transcriptPath(id(2)), [
      { ...prompt('q1', null, 0, 'From the Harness.'), entrypoint: 'sdk-ts' },
      reply('q2', 'q1', 4, 'msg-q', text('Done.'), { output: 1 }, { stop: 'end_turn', entrypoint: 'sdk-ts' }),
    ]);
  });

  expect(record.totals(id(1)).workMs).toBe(10000 + 5000 + 3000 + 7000 + 2000 + 1000);
  expect(record.totals(id(2)).workMs).toBe(4000);
});

test('a command Turn ends at its last command output, so a resume days later adds no work time', async () => {
  const day = 24 * 60 * 60;
  const user = (uuid: string, parentUuid: string, second: number, content: string): Line => app(message(uuid, parentUuid, second, { type: 'user', message: { role: 'user', content } }));
  const record = await startAfter(() =>
    writeLines(transcriptPath(id(1)), [
      app(prompt('p1', null, 0, 'Work.')),
      reply('r1', 'p1', 10, 'msg-1', text('Done.'), { output: 1 }, { stop: 'end_turn', entrypoint: 'claude-desktop' }),
      user('c1', 'r1', 20, '<command-name>/compact</command-name>'),
      app(message('b1', 'c1', 50, { type: 'system', subtype: 'compact_boundary', content: 'Conversation compacted' })),
      user('o1', 'b1', 60, '<local-command-stdout>Compacted</local-command-stdout>'),
      user('o2', 'o1', 62, '<local-command-stdout>Made-up note</local-command-stdout>'),
      app(message('m1', 'o2', 8 * day, { type: 'attachment', attachment: { type: 'date' } })),
      app(prompt('p2', 'm1', 8 * day + 5, 'Go on.')),
      reply('r2', 'p2', 8 * day + 9, 'msg-2', text('Done.'), { output: 1 }, { stop: 'end_turn', entrypoint: 'claude-desktop' }),
    ]),
  );

  expect(record.totals(id(1)).workMs).toBe(10000 + 42000 + 4000);
});

test('a Turn with no end line ends at its last line before a gap of 2 hours, but a long tool call counts', async () => {
  const appReply = (uuid: string, parentUuid: string, second: number, messageId: string, block: Line, stop?: string): Line =>
    reply(uuid, parentUuid, second, messageId, block, { output: 1 }, { stop, entrypoint: 'claude-desktop' });
  const result = (uuid: string, parentUuid: string, second: number): Line =>
    app(message(uuid, parentUuid, second, { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tool-1', content: 'ok' }] } }));
  const record = await startAfter(() => {
    writeLines(transcriptPath(id(1)), [
      app(prompt('p1', null, 0, 'Work.')),
      appReply('r1', 'p1', 10, 'msg-1', text('Working.')),
      app(message('m1', 'r1', 10 + 3 * 3600, { type: 'attachment', attachment: { type: 'date' } })),
      appReply('r2', 'm1', 20 + 3 * 3600, 'msg-2', text('Done.'), 'end_turn'),
    ]);
    writeLines(transcriptPath(id(2)), [
      app(prompt('q1', null, 0, 'Test.')),
      appReply('s1', 'q1', 5, 'msg-3', { type: 'tool_use', id: 'tool-1', name: 'Bash', input: {} }),
      result('t1', 's1', 5 + 90 * 60),
      appReply('s2', 't1', 10 + 90 * 60, 'msg-4', text('Done.'), 'end_turn'),
    ]);
  });

  expect(record.totals(id(1)).workMs).toBe(10000);
  expect(record.totals(id(2)).workMs).toBe((10 + 90 * 60) * 1000);
});

test('while a Turn runs, the work time grows', async () => {
  let clock = time(100);
  let running = true;
  const record = await startAfter(() => writeLines(transcriptPath(id(1)), [app(prompt('p1', null, 0, 'Long work.')), reply('r1', 'p1', 3, 'msg-1', text('Working.'), { output: 1 }, { entrypoint: 'claude-desktop' })]));
  await stop();
  const live = await start({ isRunning: () => running, now: () => clock });

  expect(record).not.toBe(live);
  expect(live.totals(id(1)).workMs).toBe(100000);
  clock = time(130);
  expect(live.totals(id(1)).workMs).toBe(130000);
  running = false;
  expect(live.totals(id(1)).workMs).toBe(3000);
});

test('the Cost of a reply is each token type at the price of its model, plus its web searches, with the fast prices for a fast reply and the long prompt prices of Haiku 5.5', async () => {
  const record = await startAfter(() =>
    writeLines(transcriptPath(id(1)), [
      prompt('p1', null, 0, 'Count the cost.'),
      reply('r1', 'p1', 1, 'msg-1', text('All types.'), { input: 1_000_000, output: 1_000_000, write5m: 1_000_000, write1h: 1_000_000, cacheRead: 1_000_000, webSearches: 3 }),
      reply('r2', 'r1', 2, 'msg-2', text('Fast.'), { input: 1_000_000, output: 1_000_000 }, { speed: 'fast' }),
      reply('r3', 'r2', 3, 'msg-3', text('Long prompt.'), { input: 50_000, cacheRead: 60_000, output: 10_000 }, { model: 'claude-haiku-5-5' }),
      reply('r4', 'r3', 4, 'msg-4', text('Short prompt.'), { input: 1000, output: 1000 }, { model: 'claude-haiku-5-5' }),
      reply('r5', 'r4', 5, 'msg-5', text('No price.'), { input: 300, output: 200 }, { model: 'claude-made-up-1' }),
    ]),
  );

  const totals = record.totals(id(1));
  expect(totals.cost).toBeCloseTo(37.23 + 48 + 0.053 + 0.0006, 9);
  expect(totals.noPrice).toEqual(['claude-made-up-1']);
  expect(totals).toMatchObject({ input: 2_051_300, output: 2_011_200, cached: 3_060_000, total: 2_051_300 + 2_011_200 + 3_060_000 });
});

test('the Cost of a Session equals Claude Code’s own cost-state numbers', async () => {
  const record = await startAfter(() =>
    writeLines(transcriptPath(id(1)), [
      prompt('p1', null, 0, 'Work.'),
      reply('r1', 'p1', 1, 'msg-1', text('Opus.'), { input: 10, output: 20000, cacheRead: 300000, write1h: 40000 }),
      reply('r2', 'r1', 2, 'msg-2', text('Opus.'), { input: 4, output: 6824, cacheRead: 80519, write1h: 6668 }),
      reply('r3', 'r2', 3, 'msg-3', text('Haiku.'), { input: 60000, output: 60000, webSearches: 4 }, { model: 'claude-haiku-5-5' }),
      reply('r4', 'r3', 4, 'msg-4', text('Haiku.'), { input: 53573, output: 59645, webSearches: 3 }, { model: 'claude-haiku-5-5' }),
    ]),
  );

  expect(record.totals(id(1)).cost).toBeCloseTo(0.9859838 + 0.1411798, 9);
});

test('each row of the price table gives the display name, the default context window, and the prices of its model', () => {
  expect(modelFacts('claude-opus-5-5')).toMatchObject({ name: 'Opus 5.5', contextWindow: 1_000_000, price: { input: 4, output: 20, cacheRead: 0.2, cacheWrite1h: 8 } });
  expect(modelFacts('claude-haiku-5-5')).toMatchObject({ name: 'Haiku 5.5', price: { input: 0.1, output: 0.5, webSearch: 0.01 } });
  expect(modelFacts('claude-fable-5-2')).toMatchObject({ name: 'Fable 5.2', contextWindow: 1_000_000, price: { input: 8, output: 40, cacheWrite5m: 10, cacheWrite1h: 16, cacheRead: 0.2, fastFactor: 2 } });
  expect(modelFacts('claude-haiku-4-5-20251001')?.name).toBe('Haiku 4.5');
  expect(modelFacts('claude-made-up-1')).toBeNull();
});

test('the totals of a Session give In, Out, Cached, Total, the Cost, the work time, and the lines, and they update at each new reply', async () => {
  const file = transcriptPath(id(1));
  const record = await startAfter(() => writeLines(file, workedSession()));
  expect(record.totals(id(1))).toEqual({ input: 2, output: 30, cached: 300, total: 332, cost: costOf({ model: 'claude-opus-5-5', speed: 'standard', input: 2, output: 30, cacheRead: 300, cacheWrite5m: 0, cacheWrite1h: 0, webSearches: 0 }), noPrice: [], workMs: 0, linesAdded: 2, linesRemoved: 1, words: expect.anything() });

  writeLines(file, [reply('r9', 'e1', 9, 'msg-9', text('More.'), { input: 1, output: 5 })]);

  await vi.waitFor(() => expect(record.totals(id(1))).toMatchObject({ input: 3, output: 35, total: 338 }));
});

function withTimeZone(zone: string, run: () => void): void {
  const before = process.env.TZ;
  process.env.TZ = zone;
  try {
    run();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

const day = 86400;

test('the sums over a time range group by day, week, month, or year in the local time zone, with weeks from Monday, and stack by model, Project, Origin, token type, or main Session against its Subagents', async () => {
  const record = await startAfter(() => {
    writeLines(transcriptPath(id(1)), [prompt('p1', null, 5 * day, 'Sunday.'), reply('r1', 'p1', 5 * day, 'msg-1', text('Sun.'), { output: 1000 })]);
    writeLines(subagentPath(id(1), 'a1'), [sidechain(reply('s1', 'x', 6 * day, 'msg-s1', text('Sub.'), { output: 1000 }, { model: 'claude-haiku-5-5' }), 'a1')]);
    writeLines(transcriptPath(id(2)), [app({ ...prompt('q1', null, 6 * day, 'Monday.'), cwd: 'C:\\work\\app' }), reply('q2', 'q1', 6 * day, 'msg-2', text('Mon.'), { output: 2000 }, { model: 'claude-sonnet-5-5', entrypoint: 'claude-desktop' })]);
  });
  await vi.waitFor(() => expect(record.rows(id(2)).session).not.toBeNull());
  const range = { from: time(0), to: time(14 * day) };
  const mondayUtc = (date: string): number => Date.parse(`${date}T00:00:00Z`);

  withTimeZone('UTC', () => {
    expect(record.sums({ ...range, per: 'week', stackBy: 'model' }).buckets).toEqual([
      { start: mondayUtc('2026-10-19'), stack: 'claude-opus-5-5', tokens: 1000, cost: 0.02 },
      { start: mondayUtc('2026-10-26'), stack: 'claude-haiku-5-5', tokens: 1000, cost: 0.0005 },
      { start: mondayUtc('2026-10-26'), stack: 'claude-sonnet-5-5', tokens: 2000, cost: 0.02 },
    ]);
    expect(record.sums({ ...range, per: 'week', stackBy: 'project' }).buckets.map((bucket) => [bucket.start, bucket.stack, bucket.tokens])).toEqual([
      [mondayUtc('2026-10-19'), 'C:\\work\\demo', 1000],
      [mondayUtc('2026-10-26'), 'C:\\work\\app', 2000],
      [mondayUtc('2026-10-26'), 'C:\\work\\demo', 1000],
    ]);
    expect(record.sums({ ...range, per: 'month', stackBy: 'origin' }).buckets.map((bucket) => [bucket.start, bucket.stack, bucket.tokens])).toEqual([
      [mondayUtc('2026-10-01'), 'app', 2000],
      [mondayUtc('2026-10-01'), 'cli', 2000],
    ]);
    expect(record.sums({ ...range, per: 'year', stackBy: 'subagent' }).buckets.map((bucket) => [bucket.start, bucket.stack, bucket.tokens])).toEqual([
      [mondayUtc('2026-01-01'), 'main', 3000],
      [mondayUtc('2026-01-01'), 'subagents', 1000],
    ]);
    expect(record.sums({ ...range, per: 'day', stackBy: 'token-type' }).buckets.map((bucket) => [bucket.start, bucket.stack, bucket.tokens])).toEqual([
      [mondayUtc('2026-10-25'), 'output', 1000],
      [mondayUtc('2026-10-26'), 'output', 3000],
    ]);
    expect(record.sums({ from: time(6 * day), to: range.to, per: 'week', stackBy: 'model' }).buckets.map((bucket) => bucket.stack)).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-5']);
    expect(record.sums({ ...range, per: 'year', stackBy: 'model-effort' }).buckets.map((bucket) => bucket.stack)).toEqual(['claude-haiku-5-5 · high', 'claude-opus-5-5 · high', 'claude-sonnet-5-5 · high']);
  });

  withTimeZone('Pacific/Kiritimati', () => {
    expect(record.sums({ ...range, per: 'week', stackBy: 'subagent' }).buckets).toEqual([
      { start: Date.parse('2026-10-25T10:00:00Z'), stack: 'main', tokens: 3000, cost: 0.04 },
      { start: Date.parse('2026-10-25T10:00:00Z'), stack: 'subagents', tokens: 1000, cost: 0.0005 },
    ]);
  });
});

test('the sums give the totals of each Project and each Session, and after a /cd the whole Session counts under its new Project', async () => {
  const file = transcriptPath(id(1));
  const record = await startAfter(() => {
    writeLines(file, [prompt('p1', null, 0, 'Demo.'), reply('r1', 'p1', 1, 'msg-1', text('One.'), { output: 1000 })]);
    writeLines(transcriptPath(id(2)), [{ ...prompt('q1', null, 2, 'App.'), cwd: 'C:\\work\\app' }, reply('q2', 'q1', 3, 'msg-2', text('Two.'), { output: 500 })]);
  });
  const range = { from: time(0), to: time(day), per: 'day' as const, stackBy: 'model' as const };
  await vi.waitFor(() => expect(record.rows(id(2)).session).not.toBeNull());

  expect(record.sums(range).projects).toEqual([
    { project: 'C:\\work\\app', tokens: 500, cost: 0.01, last: time(3) },
    { project: 'C:\\work\\demo', tokens: 1000, cost: 0.02, last: time(1) },
  ]);
  expect(record.sums(range).sessions).toEqual([
    { sessionId: id(1), name: 'Demo.', project: 'C:\\work\\demo', tokens: 1000, cost: 0.02, last: time(1) },
    { sessionId: id(2), name: 'App.', project: 'C:\\work\\app', tokens: 500, cost: 0.01, last: time(3) },
  ]);

  writeLines(file, [{ type: 'relocated', relocatedCwd: 'C:\\work\\app', sessionId: id(1) }]);

  await vi.waitFor(() => expect(record.sums(range).projects).toEqual([{ project: 'C:\\work\\app', tokens: 1500, cost: 0.03, last: time(3) }]));
});

test('the record tells its listeners when its rows change, once for a burst of writes', async () => {
  const file = writeLines(transcriptPath(id(1)), [prompt('p1', null, 0, 'Hello.')]);
  const record = await start();
  let changes = 0;
  record.onChange(() => changes++);

  writeLines(file, [reply('r1', 'p1', 1, 'msg-1', text('One.'), { output: 1 }), reply('r2', 'r1', 2, 'msg-2', text('Two.'), { output: 2 })]);

  await vi.waitFor(() => expect(changes).toBe(1));
  expect(outputsOf(record, id(1))).toEqual({ 'msg-1': 1, 'msg-2': 2 });
});

test('new transcript lines that write no row of the record do not tell its listeners', async () => {
  const file = writeLines(transcriptPath(id(1)), [prompt('p1', null, 0, 'Hello.'), reply('r1', 'p1', 1, 'msg-1', text('One.'), { output: 1 })]);
  const record = await start();
  let changes = 0;
  record.onChange(() => changes++);
  let read = false;
  const unsubscribe = running.at(-1)?.watcher.subscribe((event) => {
    if (event.type === 'lines') read = true;
  });

  writeLines(file, [reply('r1b', 'r1', 2, 'msg-1', text('One.'), { output: 1 })]);

  await vi.waitFor(() => expect(read).toBe(true));
  await new Promise((resolve) => setTimeout(resolve, 400));
  unsubscribe?.();
  expect(changes).toBe(0);
});

const quotaLimits = (rateLimitType: string, resetsAt: number): Line => ({ status: 'rejected', rateLimitType, resetsAt, overageStatus: 'rejected', isUsingOverage: false });

test('an API error line with quotaLimits in a CLI or an app transcript is a Limit hit with its Limit and its reset time, counted once for each Session and Limit window, and a new hit goes out as a live event', async () => {
  const hits: unknown[] = [];
  const rejected: unknown[] = [];
  const first = await start();
  first.onHit((hit) => hits.push(hit));
  first.onRejected((hit) => rejected.push(hit));
  writeLines(transcriptPath(id(1)), [
    prompt('p1', null, 0, 'Try now.'),
    apiError('e1', 'p1', 1, 'rate_limit', { quotaLimits: quotaLimits('five_hour', 1793505600) }),
    prompt('p2', 'e1', 2, 'Again.'),
    apiError('e2', 'p2', 3, 'rate_limit', { quotaLimits: quotaLimits('five_hour', 1793505600) }),
  ]);
  writeLines(transcriptPath(id(2)), [
    { ...prompt('q1', null, 0, 'From the app.'), entrypoint: 'claude-desktop' },
    { ...apiError('f1', 'q1', 4, 'rate_limit', { quotaLimits: quotaLimits('seven_day', 1793900000) }), entrypoint: 'claude-desktop' },
  ]);

  const hit = (sessionId: string, limit: string, resetsAt: number, second: number) => ({ sessionId, limit, resetsAt, time: time(second) });
  await vi.waitFor(() => expect(first.limitHits()).toEqual([hit(id(1), 'five_hour', 1793505600000, 1), hit(id(2), 'seven_day', 1793900000000, 4)]));
  expect(hits).toEqual([hit(id(1), 'five_hour', 1793505600000, 1), hit(id(2), 'seven_day', 1793900000000, 4)]);
  expect(rejected).toEqual([hit(id(1), 'five_hour', 1793505600000, 1), hit(id(1), 'five_hour', 1793505600000, 3), hit(id(2), 'seven_day', 1793900000000, 4)]);
  expect(first.rows(id(1)).apiErrors.map((row) => row.limitHit)).toEqual([true, true]);
  await stop();

  const record = await start();
  record.addHit({ sessionId: id(3), limit: 'five_hour', resetsAt: 1793505600000, time: time(9) });
  record.addHit({ sessionId: id(3), limit: 'five_hour', resetsAt: 1793505600000, time: time(10) });
  expect(record.limitHits().map((row) => row.sessionId)).toEqual([id(1), id(2), id(3)]);
});

function writeStatsSessions(): void {
  const lot = { input: 1000, output: 1000, cacheRead: 3000, webSearches: 2 };
  const opus = (uuid: string, parentUuid: string, block: Line): Line => reply(uuid, parentUuid, 10, 'msg-1', block, lot, { effort: 'max' });
  writeLines(transcriptPath(id(1)), [
    prompt('p1', null, 0, 'Plan a lot.'),
    opus('r1', 'p1', toolUse('call-e', 'Edit', { file_path: 'C:\\work\\demo\\a.txt' })),
    opus('r2', 'r1', toolUse('call-m', 'mcp__made_up__list_items')),
    opus('r3', 'r2', toolUse('call-a', 'Agent')),
    opus('r4', 'r3', toolUse('call-s', 'WebSearch')),
    opus('r5', 'r4', toolUse('call-f', 'WebFetch')),
    toolResult('t1', 'r5', 11, 'call-e', { filePath: 'C:\\work\\demo\\a.txt', structuredPatch: [hunk(['-a', '+b', '+c'])] }),
    compaction('k1', 't1', 100, 'manual'),
    compaction('k2', 'k1', 200, 'auto'),
    apiError('e1', 'k2', 300, 'rate_limit', { quotaLimits: quotaLimits('five_hour', 1793505600) }),
    apiError('e2', 'e1', 400, 'server_error'),
    turnDuration('d1', 'e2', 1800, 1_800_000),
    reply('r6', 'd1', day + 60, 'msg-3', text('Fast.'), { output: 1000 }, { model: 'claude-haiku-5-5', effort: 'high', speed: 'fast' }),
  ]);
  writeLines(transcriptPath(id(2)), [
    app({ ...prompt('q1', null, day + 7200, 'App work.'), cwd: 'C:\\work\\app' }),
    reply('q2', 'q1', day + 8400, 'msg-2', text('Done.'), { output: 2000 }, { model: 'claude-sonnet-5-5', effort: 'high', stop: 'end_turn', entrypoint: 'claude-desktop' }),
  ]);
}

test('the stats give each rule of the other stats over the range, the heatmap and the streaks over the last 12 months, and the records over all time, and a Delete changes no stat', async () => {
  const resetOne = time(18000);
  const resetTwo = time(day + 18000);
  const record = await startAfter(writeStatsSessions);
  await stop();
  const live = await start({ now: () => time(day + 7200) });
  live.addReadings([
    { limit: 'five_hour', percent: 10, resetsAt: resetOne, asOf: time(10), source: 'usage-run' },
    { limit: 'five_hour', percent: 40, resetsAt: resetOne, asOf: time(20), source: 'usage-run' },
    { limit: 'five_hour', percent: 5, resetsAt: resetTwo, asOf: time(day + 10), source: 'usage-run' },
  ]);
  const range = { from: time(-day), to: time(3 * day) };
  expect(record).not.toBe(live);

  withTimeZone('UTC', () => {
    expect(live.stats(range)).toEqual({
      heatmap: [
        { day: Date.parse('2026-10-20T00:00:00Z'), tokens: 5000, cost: 0.0446 },
        { day: Date.parse('2026-10-21T00:00:00Z'), tokens: 3000, cost: 0.0205 },
      ],
      streaks: { current: 2, longest: 2, activeDays: 2 },
      sessionsByOrigin: { app: 1, cli: 1 },
      promptsByOrigin: { app: 1, cli: 1 },
      workMs: 3_000_000,
      peakHour: 12,
      linesByProject: [{ project: 'C:\\work\\demo', added: 2, removed: 1 }],
      models: [
        { model: 'claude-opus-5-5', tokens: 5000, share: 0.625 },
        { model: 'claude-sonnet-5-5', tokens: 2000, share: 0.25 },
        { model: 'claude-haiku-5-5', tokens: 1000, share: 0.125 },
      ],
      favoriteModel: 'claude-opus-5-5',
      efforts: [
        { effort: 'max', share: 0.625 },
        { effort: 'high', share: 0.375 },
      ],
      fastShare: 0.125,
      cacheShare: 0.75,
      averageContext: 4000 / 3,
      tools: ['Agent', 'Edit', 'WebFetch', 'WebSearch', 'mcp__made_up__list_items'].map((name) => ({ name, calls: 1 })),
      subagents: 1,
      webSearches: 3,
      webFetches: 1,
      compactions: { manual: 1, auto: 1 },
      apiErrors: [
        { error: 'rate_limit', count: 1 },
        { error: 'server_error', count: 1 },
      ],
      limitHits: 1,
      records: {
        biggestDay: { day: Date.parse('2026-10-20T00:00:00Z'), tokens: 5000 },
        longestSession: { sessionId: id(1), name: 'Plan a lot.', workMs: 1_800_000 },
        costliestSession: { sessionId: id(1), name: 'Plan a lot.', cost: expect.closeTo(0.0451, 9) },
      },
      limitHistory: [
        { limit: 'five_hour', name: '5-hour limit', end: resetTwo, percent: 5 },
        { limit: 'five_hour', name: '5-hour limit', end: resetOne, percent: 40 },
      ],
      weights: { context: 4000, replies: 3, hours: expect.any(Array) },
    });
  });

  const before = withTimeZoneValue('UTC', () => live.stats(range));
  fs.rmSync(transcriptPath(id(1)));
  await vi.waitFor(() => expect(running[0]?.sessions.list().map((session) => session.sessionId)).toEqual([id(2)]));
  expect(withTimeZoneValue('UTC', () => live.stats(range))).toEqual(before);
});

function withTimeZoneValue<T>(zone: string, read: () => T): T {
  let value: T | undefined;
  withTimeZone(zone, () => {
    value = read();
  });
  return value as T;
}

const wordsSession = (): Line[] => [
  prompt('p1', null, 0, 'Explain the plan now.'),
  reply('r1', 'p1', 1, 'msg-1', thinking('Some hidden thought that does not count.'), { output: 3 }),
  reply('r2', 'r1', 2, 'msg-1', text('Here is the plan.'), { output: 9 }),
  reply('r3', 'r2', 3, 'msg-1', toolUse('call-1', 'Read', { file_path: 'C:\work\demo\a.ts' }), { output: 12 }),
  toolResult('t1', 'r3', 4, 'call-1'),
  reply('r4', 't1', 5, 'msg-2', text('Done 👍 ok'), { output: 4 }, { stop: 'end_turn' }),
  message('m1', 'r4', 6, { type: 'user', isMeta: true, message: { role: 'user', content: 'Injected text that does not count.' } }),
];

test('the words of you count a Prompt that Claude reads in the middle of a Turn', async () => {
  const record = await startAfter(() =>
    writeLines(transcriptPath(id(1)), [
      ...wordsSession().slice(0, 5),
      message('q1', 't1', 4, { type: 'attachment', attachment: { type: 'queued_command', prompt: 'Also this.', commandMode: 'prompt', origin: { kind: 'human' } } }),
      message('q2', 'q1', 4, { type: 'attachment', attachment: { type: 'queued_command', prompt: 'A made-up hand-back.', commandMode: 'prompt', origin: { kind: 'peer' }, isMeta: true } }),
      reply('r4', 'q2', 5, 'msg-2', text('Done 👍 ok'), { output: 4 }, { stop: 'end_turn' }),
    ]),
  );

  expect(record.totals(id(1)).words.you).toEqual({ words: 6, chars: 31 });
});

test('the words of you count the command line that you typed, and not the skill text that the command expands', async () => {
  const record = await startAfter(() =>
    writeLines(transcriptPath(id(1)), [
      message('c1', null, 0, { type: 'user', message: { role: 'user', content: '<command-message>demo</command-message>\n<command-name>/demo</command-name>\n<command-args>Fix the build</command-args>' } }),
      message('c2', 'c1', 0, { type: 'user', isMeta: true, message: { role: 'user', content: [{ type: 'text', text: 'A long made-up skill text that you did not write.' }] } }),
      reply('r1', 'c2', 1, 'msg-1', text('Fixed.'), { output: 3 }, { stop: 'end_turn' }),
      prompt('p2', 'r1', 2, 'continue'),
    ]),
  );

  expect(record.totals(id(1)).words.you).toEqual({ words: 5, chars: 27 });
});

test('the words and characters of a Session count your Prompts and the text of the replies, and not thinking, tool calls, tool output, or Subagents', async () => {
  const record = await startAfter(() => {
    writeLines(transcriptPath(id(1)), wordsSession());
    writeLines(subagentPath(id(1), 'a1'), [sidechain(reply('s1', 'x', 7, 'msg-s1', text('Words of a Subagent.'), { output: 6 }), 'a1')]);
  });

  expect(record.totals(id(1)).words).toEqual({ you: { words: 4, chars: 21 }, claude: { words: 7, chars: 26 } });
});

test('a reply text that a copy carries into a second transcript counts once, and a line read twice changes no count', async () => {
  const record = await startAfter(() => writeLines(transcriptPath(id(2)), wordsSession()));
  await stop();
  writeLines(transcriptPath(id(1)), [...wordsSession().map((line) => ({ ...line, uuid: `copy-${String(line.uuid)}` }))]);
  writeLines(transcriptPath(id(2)), [reply('r5', 'r4', 8, 'msg-2', text('Done 👍 ok'), { output: 4 })]);
  const again = await start();

  expect(record).not.toBe(again);
  expect(again.totals(id(2)).words.claude).toEqual({ words: 7, chars: 26 });
  expect(again.totals(id(1)).words.claude).toEqual({ words: 0, chars: 0 });
});

test('the word sums give the words and characters of the range', async () => {
  const record = await startAfter(() => writeLines(transcriptPath(id(1)), wordsSession()));
  expect(record.wordSums({ from: time(0), to: time(3), per: 'year' }).buckets).toEqual([{ start: expect.any(Number), you: expect.objectContaining({ words: 4, chars: 21 }), claude: expect.objectContaining({ words: 4, chars: 17 }) }]);
});

test('a record from before the word counts fills the words one time, with no other change', async () => {
  await startAfter(() => writeLines(transcriptPath(id(1)), wordsSession()));
  await stop();
  store.db.exec('UPDATE usage_fills SET words = 0; UPDATE usage_prompts SET words = 0, chars = 0; DELETE FROM usage_reply_texts');
  const progress: FillProgress[] = [];

  const record = await start({ onProgress: (step) => progress.push(step) });

  expect(record.totals(id(1)).words).toEqual({ you: { words: 4, chars: 21 }, claude: { words: 7, chars: 26 } });
  expect(outputsOf(record, id(1))).toEqual({ 'msg-1': 12, 'msg-2': 4 });
  expect(progress.at(-1)).toMatchObject({ filling: false });
  await stop();
  const later: FillProgress[] = [];
  await start({ onProgress: (step) => later.push(step) });
  expect(later).toEqual([]);
});

const reminderPrompt = (uuid: string, parentUuid: string | null, second: number, words: string): Line =>
  app(
    message(uuid, parentUuid, second, {
      type: 'user',
      message: { role: 'user', content: [{ type: 'text', text: '<system-reminder>\nA long notice from the app that you did not write.\n</system-reminder>\n\n' }, { type: 'text', text: words }] },
      origin: { kind: 'human' },
    }),
  );

test('your words leave out the system reminders that the app puts into a Prompt, and the Session totals and the all-time stats agree', async () => {
  const record = await startAfter(() =>
    writeLines(transcriptPath(id(1)), [reminderPrompt('p1', null, 0, 'Start all five'), reply('r1', 'p1', 1, 'msg-1', text('Started them.'), { output: 3 }, { stop: 'end_turn', entrypoint: 'claude-desktop' })]),
  );

  expect(record.totals(id(1)).words).toEqual({ you: { words: 3, chars: 14 }, claude: { words: 2, chars: 13 } });
  const [bucket] = record.wordSums({ from: 0, to: time(day), per: 'year' }).buckets;
  expect({ you: { words: bucket?.you.words, chars: bucket?.you.chars }, claude: { words: bucket?.claude.words, chars: bucket?.claude.chars } }).toEqual(record.totals(id(1)).words);
});

test('a record from an older word rule counts the words again one time', async () => {
  await startAfter(() => writeLines(transcriptPath(id(1)), [reminderPrompt('p1', null, 0, 'Start all five')]));
  await stop();
  store.db.exec('UPDATE usage_fills SET words = 1; UPDATE usage_prompts SET words = 99, chars = 99');

  const record = await start();

  expect(record.totals(id(1)).words.you).toEqual({ words: 3, chars: 14 });
  await stop();
  const later: FillProgress[] = [];
  await start({ onProgress: (step) => later.push(step) });
  expect(later).toEqual([]);
});

test('a restart during the word count goes on: it reads only the files that it did not count before', async () => {
  for (let n = 1; n <= 30; n++) writeLines(transcriptPath(id(n)), [prompt(`p${n}`, null, 0, 'Count these three.')]);
  await start();
  await stop();
  store.db.exec('UPDATE usage_fills SET words = 1; UPDATE usage_prompts SET words = 0, chars = 0');
  let stopped: Promise<void> | undefined;
  const first = open({ onProgress: (step, record) => (stopped ??= step.done === 3 ? record.close() : undefined) });
  await first.ready;
  await stopped;
  await stop();
  const counted = store.db.prepare('SELECT path FROM usage_word_files').all().map((row) => String(row.path));
  expect(counted.length).toBeGreaterThan(0);
  expect(counted.length).toBeLessThan(30);
  store.db.exec(`UPDATE usage_prompts SET words = 7 WHERE words = 3`);
  const progress: FillProgress[] = [];

  const record = await start({ onProgress: (step) => progress.push(step) });

  const words = Array.from({ length: 30 }, (_, index) => record.totals(id(index + 1)).words.you.words);
  expect(words.filter((count) => count === 7)).toHaveLength(counted.length);
  expect(words.filter((count) => count === 3)).toHaveLength(30 - counted.length);
  expect(progress.at(-1)).toEqual({ filling: false, done: 30, total: 30 });
  expect(store.db.prepare('SELECT COUNT(*) AS n FROM usage_word_files').get()?.n).toBe(0);
});

test('the copied lines of a Harness Fork count one time, under its source: its copied replies, Prompts, and turns add nothing to the Fork', async () => {
  const source = [prompt('p1', null, 0, 'Start here.'), reply('r1', 'p1', 1, 'msg-1', text('Started.'), { output: 50 }, { stop: 'end_turn' })];
  const copied = { forkedFrom: { sessionId: id(2), messageUuid: 'x' } };
  const record = await startAfter(() => {
    writeLines(transcriptPath(id(2)), source);
    writeLines(transcriptPath(id(1)), [
      ...source.map((line) => ({ ...line, ...copied, uuid: `copy-${String(line.uuid)}`, parentUuid: line.parentUuid === null ? null : `copy-${String(line.parentUuid)}` })),
      prompt('p2', 'copy-r1', 3, 'Go on in the Fork.'),
      reply('r3', 'p2', 4, 'msg-3', text('Went on.'), { output: 7 }, { stop: 'end_turn' }),
    ]);
  });

  expect(outputsOf(record, id(2))).toEqual({ 'msg-1': 50 });
  expect(outputsOf(record, id(1))).toEqual({ 'msg-3': 7 });
  expect(record.rows(id(1)).prompts).toHaveLength(1);
  expect(record.totals(id(1)).words.you).toEqual({ words: 5, chars: 18 });
});

test('the Limit history gives the Stats name of each Limit, and a Limit with no window, such as the usage credits, splits only at a new reset time', async () => {
  const record = await start({ now: () => time(20 * day) });
  record.addReadings([
    { limit: 'seven_day_opus', percent: 30, resetsAt: time(5 * day), asOf: time(10), source: 'rate-limit-event' },
    { limit: 'overage', percent: 10, resetsAt: null, asOf: time(20), source: 'usage-run' },
    { limit: 'overage', percent: 25, resetsAt: null, asOf: time(9 * day), source: 'usage-run' },
  ]);
  expect(record.stats({ from: time(-day), to: time(30 * day) }).limitHistory).toEqual([
    { limit: 'overage', name: 'Usage credits', end: time(9 * day), percent: 25 },
    { limit: 'seven_day_opus', name: 'Weekly limit, Opus', end: time(5 * day), percent: 30 },
  ]);
});

test('readings of one Limit window whose reset time moves by a second give one row of the Limit history, and a new reset time gives a new row', async () => {
  const record = await start({ now: () => time(20 * day) });
  const reset = time(5 * day);
  record.addReadings([
    { limit: 'seven_day', percent: 30, resetsAt: reset - 495, asOf: time(10), source: 'usage-run' },
    { limit: 'seven_day', percent: 31, resetsAt: reset + 1004, asOf: time(20), source: 'rate-limit-event' },
    { limit: 'seven_day', percent: 32, resetsAt: reset - 1, asOf: time(30), source: 'usage-run' },
    { limit: 'seven_day', percent: 33, resetsAt: reset + 2, asOf: time(40), source: 'rate-limit-event' },
    { limit: 'seven_day', percent: 4, resetsAt: reset + 7 * day, asOf: time(6 * day), source: 'usage-run' },
  ]);
  expect(record.stats({ from: time(-day), to: time(30 * day) }).limitHistory).toEqual([
    { limit: 'seven_day', name: 'Weekly limit', end: wholeMinute(reset + 7 * day), percent: 4 },
    { limit: 'seven_day', name: 'Weekly limit', end: wholeMinute(reset), percent: 33 },
  ]);
});

test('a reply that an app Fork copied counts under the older source, also when the Fork has the smaller file name, in the catch-up and in the backfill', async () => {
  const lines = (prefix: string) => [prompt(`${prefix}p1`, null, 0, 'Start here.'), reply(`${prefix}r1`, `${prefix}p1`, 1, 'msg-1', text('Started.'), { output: 50 }, { stop: 'end_turn' })];
  const write = async (): Promise<void> => {
    writeLines(transcriptPath(id(2)), lines('s-'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    writeLines(transcriptPath(id(1)), lines('f-'));
  };

  await start();
  await stop();
  await write();
  const caughtUp = await start();
  expect([outputsOf(caughtUp, id(2)), outputsOf(caughtUp, id(1))]).toEqual([{ 'msg-1': 50 }, {}]);
  await stop();
});

test('the backfill also counts a copied reply under the older source', async () => {
  writeLines(transcriptPath(id(2)), [prompt('s-p1', null, 0, 'Start here.'), reply('s-r1', 's-p1', 1, 'msg-1', text('Started.'), { output: 50 }, { stop: 'end_turn' })]);
  await new Promise((resolve) => setTimeout(resolve, 50));
  writeLines(transcriptPath(id(1)), [prompt('f-p1', null, 0, 'Start here.'), reply('f-r1', 'f-p1', 1, 'msg-1', text('Started.'), { output: 50 }, { stop: 'end_turn' })]);
  const filled = await start();
  await vi.waitFor(() => expect(filled.progress().filling).toBe(false));
  expect([outputsOf(filled, id(2)), outputsOf(filled, id(1))]).toEqual([{ 'msg-1': 50 }, {}]);
});

test('a fill worker that fails ends the fill progress, so the Stats page does not show the backfill as running', async () => {
  const record = await start({ fillWorker: new URL('../../../test/helpers/failing-fill-worker.ts', import.meta.url) });
  expect(record.progress().filling).toBe(false);
});
