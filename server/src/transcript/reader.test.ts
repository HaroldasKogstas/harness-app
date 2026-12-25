import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ReadOptions, SessionModel, TranscriptLine } from '@harness/extension-api';
import { writeLongTranscript } from '../../../test/helpers/long-transcript.ts';
import { buildSession } from './model.ts';
import { createSessionCache, readSession } from './reader.ts';

const fixtures = path.join(import.meta.dirname, '..', '..', '..', 'test', 'fixtures', 'transcripts', 'reader');
const sessionId = '5e55a0f1-0000-4000-8000-000000000001';

let tmp: string;
let projectDir: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-reader-'));
  projectDir = path.join(tmp, 'claude', 'projects', 'C--work-demo');
  fs.mkdirSync(projectDir, { recursive: true });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  fs.rmSync(tmp, { recursive: true, force: true });
});

function place(name: string, lineCount = Infinity): string {
  const file = path.join(projectDir, `${sessionId}.jsonl`);
  fs.writeFileSync(file, fs.readFileSync(path.join(fixtures, `${name}.jsonl`), 'utf8').split('\n').slice(0, lineCount).join('\n'));
  const folder = path.join(fixtures, name);
  if (fs.existsSync(folder)) fs.cpSync(folder, path.join(projectDir, sessionId), { recursive: true });
  return file;
}

const fixtureLines = (file: string): Array<Record<string, unknown>> =>
  fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .map((line) => (line === '' ? {} : JSON.parse(line)));

const fixtureLine = (name: string, lineNumber: number): Record<string, unknown> => fixtureLines(path.join(fixtures, `${name}.jsonl`))[lineNumber - 1] ?? {};

function uuidsIn(name: string, ...ranges: Array<[number, number]>): string[] {
  const lines = fixtureLines(path.join(fixtures, `${name}.jsonl`));
  return ranges.flatMap(([from, to]) => lines.slice(from - 1, to).flatMap((line) => (typeof line.uuid === 'string' ? [line.uuid] : [])));
}

const uuidOn = (name: string, lineNumber: number): string => String(fixtureLine(name, lineNumber).uuid);

const uuids = (model: SessionModel): string[] => model.lines.map((line) => line.uuid);

function lineOf(model: SessionModel, uuid: string): TranscriptLine {
  const line = model.lines.find((item) => item.uuid === uuid);
  if (line === undefined) throw new Error(`The model has no line ${uuid}.`);
  return line;
}

const userKinds = async (file: string, sentPrompts?: ReadonlySet<string>): Promise<string[]> =>
  (await readSession(file, sentPrompts === undefined ? {} : { sentPrompts })).lines.filter((line) => line.type === 'user').map((line) => line.kind);

test('skips unknown line types and unknown fields', async () => {
  const model = await readSession(place('cli-rewind'));

  expect(uuids(model)).toEqual(uuidsIn('cli-rewind', [1, 56]));
  expect(fixtureLine('cli-rewind', 3)).toHaveProperty('userType');
  expect(lineOf(model, uuidOn('cli-rewind', 3))).not.toHaveProperty('userType');
});

test('skips lines that do not parse', async () => {
  const model = await readSession(place('synthetic-broken-lines'));

  expect(uuids(model)).toEqual(['p1', 'r1']);
});

test('takes the Session ID from the file name, also when the lines name another Session', async () => {
  const model = await readSession(place('synthetic-app-fork'));
  const source = 'aaaaaaaa-0000-4000-8000-00000000000a';

  expect(model.sessionId).toBe(sessionId);
  expect(model.lines.map((line) => line.sessionId)).toEqual([source, source, sessionId, sessionId]);
});

test('links the tree across a compaction, so the main line runs from a last-prompt leaf before the compaction to the newest line after it', async () => {
  const model = await readSession(place('compaction'));

  expect(fixtureLine('compaction', 44)).toMatchObject({ type: 'last-prompt', leafUuid: uuidOn('compaction', 43) });
  expect(model.mainLine).toEqual(uuidsIn('compaction', [1, 61]));
  expect(model.sidePaths).toEqual([]);
  expect(lineOf(model, uuidOn('compaction', 50))).toMatchObject({
    kind: 'compaction',
    parent: uuidOn('compaction', 43),
    compactMetadata: { trigger: 'manual', preTokens: 62215, durationMs: 72916 },
  });
  expect(lineOf(model, uuidOn('compaction', 51)).kind).toBe('compact-summary');
});

test('a compaction whose logical parent is not in the file links to the last message line before it, so the earlier lines stay on the main line', async () => {
  const name = 'compaction-missing-parent';
  const boundary = fixtureLine(name, 18);
  const model = await readSession(place(name));

  expect(boundary).toMatchObject({ subtype: 'compact_boundary', parentUuid: null });
  expect(fixtureLines(path.join(fixtures, `${name}.jsonl`)).some((line) => line.uuid === boundary.logicalParentUuid)).toBe(false);
  expect(lineOf(model, String(boundary.uuid)).parent).toBe(uuidOn(name, 17));
  expect(model.mainLine).toEqual(uuidsIn(name, [1, 45]));
  expect(model.sidePaths).toEqual([]);
});

test('a message line whose parent is not in the file links to the last message line before it, so the earlier lines stay on the main line', async () => {
  const model = await readSession(place('synthetic-lost-parent'));

  expect(lineOf(model, 'r2').parent).toBe('p2');
  expect(model.mainLine).toEqual(['p1', 'r1', 'p2', 'r2', 'p3', 'r3']);
  expect(model.sidePaths).toEqual([]);
});

test('a manual app compaction that the next line skips stays on the main line in file order', async () => {
  const model = await readSession(place('synthetic-app-compaction'));

  expect(model.mainLine).toEqual(['p1', 'r1', 'c1', 'cs', 'm1', 'p2', 'r2']);
  expect(model.sidePaths).toEqual([]);
  expect(model.turns.map((turn) => [turn.start, turn.end])).toEqual([
    ['p1', 'r1'],
    ['p2', 'r2'],
  ]);
});

test('a uuid that repeats in one file gives one node, from its first line', async () => {
  const model = await readSession(place('synthetic-repeat'));

  expect(uuids(model)).toEqual(['p1', 'r1', 'tr1', 'r2', 'p2', 'r3']);
  expect(lineOf(model, 'p1')).toMatchObject({ parent: null, gitBranch: 'main', entrypoint: 'cli', version: '2.1.316' });
  expect(lineOf(model, 'tr1').toolUseResult).toMatchObject({ type: 'create', filePath: 'C:\\work\\notes\\notes.md' });
  expect(model.mainLine).toEqual(['p1', 'r1', 'tr1', 'r2', 'p2', 'r3']);
});

test('the main line runs from the leaf of the last last-prompt line to its newest line, and every other message line is a side path', async () => {
  const model = await readSession(place('cli-rewind'));
  const sidePath = uuidsIn('cli-rewind', [7, 26]);

  expect(fixtureLine('cli-rewind', 51)).toMatchObject({ type: 'last-prompt', leafUuid: uuidOn('cli-rewind', 50) });
  expect(model.mainLine).toEqual(uuidsIn('cli-rewind', [3, 5], [31, 56]));
  expect(model.sidePaths).toEqual([{ leavesAt: uuidOn('cli-rewind', 5), lines: sidePath }]);
  expect(model.lines.filter((line) => line.sidePath).map((line) => line.uuid)).toEqual(sidePath);
});

test('the explicit last-prompt line of a CLI rewind names no line, so the main line ends at the last message line', async () => {
  const model = await readSession(place('cli-rewind', 42));

  expect(fixtureLine('cli-rewind', 27)).toMatchObject({ type: 'last-prompt', leafUuid: uuidOn('cli-rewind', 26) });
  expect(fixtureLine('cli-rewind', 42)).toEqual({ type: 'last-prompt', leafUuid: '00000000-0000-0000-0000-000000000000', explicit: true, sessionId: expect.any(String) });
  expect(model.mainLine).toEqual(uuidsIn('cli-rewind', [3, 5], [31, 41]));
  expect(model.sidePaths).toEqual([{ leavesAt: uuidOn('cli-rewind', 5), lines: uuidsIn('cli-rewind', [7, 26]) }]);
});

test('the lines of parallel tool calls stay on the main line', async () => {
  const model = await readSession(place('parallel'));
  const lines = uuidsIn('parallel', [1, 33]);

  expect(fixtureLine('parallel', 13).parentUuid).toBe(uuidOn('parallel', 11));
  expect(fixtureLine('parallel', 15).parentUuid).toBe(uuidOn('parallel', 12));
  expect(model.mainLine).toEqual(lines);
  expect(model.sidePaths).toEqual([]);
  expect(model.turns.map((turn) => turn.lines)).toEqual([lines]);
});

test('a parallel tool call that waits stays on the main line, and it is the last tool call', async () => {
  const model = await readSession(place('parallel-wait'));

  expect(model.mainLine).toEqual(uuidsIn('parallel-wait', [1, 13]));
  expect(model.sidePaths).toEqual([]);
  expect(model.lastToolCall).toMatchObject({ name: 'PowerShell', line: uuidOn('parallel-wait', 12), answered: false });
});

test('an earlier parallel tool call that waits is the last tool call, also when a later call of the same reply has its result', async () => {
  const model = await readSession(place('synthetic-parallel-earlier-waits'));

  expect(model.lastToolCall).toEqual({ id: 'toolu_A', name: 'WebFetch', input: { url: 'https://example.com/notes', prompt: 'Give the title.' }, line: 'r1a', answered: false });
});

test('the unanswered tool call of a cut-off turn that continued by itself is a side path', async () => {
  const model = await readSession(place('synthetic-cut-off'));

  expect(model.mainLine).toEqual(['p1', 'r1a', 'cont', 'r2', 'trY', 'r3']);
  expect(model.sidePaths).toEqual([{ leavesAt: 'r1a', lines: ['r1b'] }]);
  expect(model.turns.filter((turn) => !turn.sidePath).map((turn) => [turn.start, turn.end])).toEqual([['p1', 'r3']]);
  expect(model.lastToolCall).toMatchObject({ id: 'toolu_Y', answered: true });
});

test('a rewind point from the caller comes first', async () => {
  const model = await readSession(place('cli-rewind'), { rewindPoint: uuidOn('cli-rewind', 26) });

  expect(model.mainLine).toEqual(uuidsIn('cli-rewind', [3, 26]));
  expect(model.sidePaths).toEqual([{ leavesAt: uuidOn('cli-rewind', 5), lines: uuidsIn('cli-rewind', [31, 56]) }]);
});

test('groups the lines into Turns on the main line and on side paths', async () => {
  const model = await readSession(place('retry'));

  expect(model.turns).toEqual([
    { start: uuidOn('retry', 4), end: null, endedBy: null, lines: uuidsIn('retry', [4, 9], [23, 36]), sidePath: false },
    { start: uuidOn('retry', 37), end: null, endedBy: null, lines: uuidsIn('retry', [37, 37], [41, 50]), sidePath: false },
    { start: uuidOn('retry', 51), end: null, endedBy: null, lines: uuidsIn('retry', [51, 51]), sidePath: false },
    { start: uuidOn('retry', 11), end: uuidOn('retry', 20), endedBy: 'api-error', lines: uuidsIn('retry', [11, 20]), sidePath: true },
  ]);
});

test('a Turn starts at a skill command and takes in its skill text', async () => {
  const model = await readSession(place('skill'));

  expect([3, 4].map((lineNumber) => lineOf(model, uuidOn('skill', lineNumber)).kind)).toEqual(['command', 'meta']);
  expect(model.turns).toEqual([{ start: uuidOn('skill', 3), end: null, endedBy: null, lines: uuidsIn('skill', [3, 24]), sidePath: false }]);
});

test('a task report starts a Turn', async () => {
  const model = await readSession(place('sdk-ts'));

  expect(lineOf(model, uuidOn('sdk-ts', 31)).kind).toBe('task-notification');
  expect(model.turns.map((turn) => [turn.start, turn.end])).toEqual(
    [
      [3, 28],
      [31, 40],
      [42, 44],
    ].map(([start = 0, end = 0]) => [uuidOn('sdk-ts', start), uuidOn('sdk-ts', end)]),
  );
});

test('a task report starts a Turn only when a reply comes after it, so a report with no reply stays outside the Turns, also at the end, and a report during a turn joins that turn', async () => {
  const model = await readSession(place('synthetic-task-reports'));

  expect(model.turns.map((turn) => [turn.start, turn.end, turn.endedBy])).toEqual([
    ['p1', 'r1', 'reply'],
    ['p2', 'r2', 'reply'],
    ['tn2', 'r3', 'reply'],
    ['p4', 'r4b', 'reply'],
  ]);
  expect(model.turns.at(-1)?.lines).toEqual(['p4', 'r4a', 'tr4', 'tn4', 'r4b']);
  expect(model.turns.flatMap((turn) => turn.lines)).not.toContain('tn1');
  expect(model.turns.flatMap((turn) => turn.lines)).not.toContain('tn5');
});

test('when the last leaf is the result of one parallel call, the latest message is the newest line under any block or result of that reply', async () => {
  const model = await readSession(place('parallel-out-of-order'));

  expect(model.mainLine).toEqual(expect.arrayContaining(uuidsIn('parallel-out-of-order', [33, 40])));
  expect(model.mainLine.at(-1)).toBe(uuidOn('parallel-out-of-order', 40));
  expect(model.sidePaths).toEqual([]);
});

test('marks your Prompts but never an isMeta line, and starts Turns at hand-backs, messages from other Sessions, and timer ticks', async () => {
  const model = await readSession(place('synthetic-turn-starts'));

  expect(model.lines.map((line) => [line.uuid, line.kind])).toEqual([
    ['p1', 'prompt'],
    ['r1', 'reply'],
    ['pe', 'peer'],
    ['r3', 'reply'],
    ['xs', 'cross-session'],
    ['r4', 'reply'],
    ['sc', 'scheduled'],
    ['r5', 'reply'],
    ['sk', 'command'],
    ['skb', 'meta'],
    ['skc', 'meta'],
    ['r6a', 'reply'],
    ['tr6', 'tool-result'],
    ['q', 'attachment'],
    ['r6b', 'reply'],
    ['r6c', 'reply'],
  ]);
  expect(model.turns.map((turn) => [turn.start, turn.end])).toEqual([
    ['p1', 'r1'],
    ['pe', 'r3'],
    ['xs', 'r4'],
    ['sc', 'r5'],
    ['sk', 'r6c'],
  ]);
  expect(model.turns.at(-1)?.lines).toEqual(['sk', 'skb', 'skc', 'r6a', 'tr6', 'q', 'r6b', 'r6c']);
});

test('a typed Prompt after a cut-off turn starts a new Turn, and a queued Prompt joins the turn that runs', async () => {
  const model = await readSession(place('synthetic-cut-off-resume'));

  expect(model.turns).toEqual([
    { start: 'p1', end: null, endedBy: null, lines: ['p1', 'r1'], sidePath: false },
    { start: 'p2', end: 'r2b', endedBy: 'reply', lines: ['p2', 'r2a', 'tr2', 'q', 'r2b'], sidePath: false },
  ]);
});

test('an app Prompt after a Turn that ends on a tool call starts a new Turn, the cut Turn ends at its last line when all its tool calls have results, and a Prompt that Claude reads in the middle of a Turn joins it', async () => {
  const name = 'app-prompt-after-wrap-up';
  const model = await readSession(place(name));

  expect(fixtureLine(name, 6)).toMatchObject({ type: 'attachment', attachment: { type: 'queued_command' } });
  expect(fixtureLine(name, 43)).toMatchObject({ type: 'user', promptSource: 'sdk', origin: { kind: 'human' } });
  expect(model.turns.map((turn) => turn.lines)).toEqual([uuidsIn(name, [2, 42]), uuidsIn(name, [43, 47])]);
  expect(model.turns.map((turn) => [turn.end, turn.endedBy])).toEqual([
    [uuidOn(name, 42), 'reply'],
    [null, null],
  ]);
});

test('in an sdk-ts transcript, the Prompts are the lines that the engine server records as sent', async () => {
  const file = place('sdk-ts');

  expect(await userKinds(file, new Set([uuidOn('sdk-ts', 3), uuidOn('sdk-ts', 42)]))).toEqual(['prompt', 'tool-result', 'task-notification', 'tool-result', 'prompt']);
  expect(await userKinds(file)).toEqual(['user', 'tool-result', 'task-notification', 'tool-result', 'user']);
});

test('in an sdk-ts transcript, a message from another Session is no Prompt, but a sent Prompt that quotes one is', async () => {
  const file = place('synthetic-sdk-ts');

  expect(await userKinds(file, new Set(['s-p1', 's-p2', 's-p3']))).toEqual(['prompt', 'cross-session', 'prompt', 'prompt']);
  expect(await userKinds(file)).toEqual(['user', 'cross-session', 'user', 'cross-session']);
});

test('a run with commands only has no Prompt and no Turn', async () => {
  const model = await readSession(place('command-only'));

  expect(model.lines.map((line) => line.kind)).toEqual(['meta', 'command', 'command-output']);
  expect(lineOf(model, uuidOn('command-only', 4)).content).toMatch(/^<command-name>\//);
  expect(model.turns).toEqual([]);
});

test('a reply that stops at a stop sequence ends the Turn, so the next Prompt starts a new Turn', async () => {
  const model = await readSession(place('synthetic-stop-sequence'));

  expect(model.turns).toEqual([
    { start: 'p1', end: 'r1', endedBy: 'reply', lines: ['p1', 'r1'], sidePath: false },
    { start: 'p2', end: 'r2', endedBy: 'reply', lines: ['p2', 'r2'], sidePath: false },
  ]);
});

test('an Esc stop ends the Turn, also when it stops a tool call', async () => {
  const stop = await readSession(place('esc-stop'));
  const toolStop = await readSession(place('esc-stop-tool'));

  expect(stop.turns.map((turn) => [turn.start, turn.end, turn.endedBy])).toEqual([[uuidOn('esc-stop', 5), uuidOn('esc-stop', 11), 'interrupt']]);
  expect(toolStop.turns.map((turn) => [turn.start, turn.end, turn.endedBy])).toEqual([[uuidOn('esc-stop-tool', 3), uuidOn('esc-stop-tool', 47), 'interrupt']]);
});

test('an API error with the Limit hit ends the Turn', async () => {
  const model = await readSession(place('limit-hit'));

  expect(model.turns.map((turn) => [turn.start, turn.end, turn.endedBy])).toEqual([[uuidOn('limit-hit', 3), uuidOn('limit-hit', 9), 'api-error']]);
  expect(lineOf(model, uuidOn('limit-hit', 9))).toMatchObject({ kind: 'api-error', error: 'rate_limit', apiErrorStatus: 429, model: '<synthetic>' });
});

test('an API error with the Limit hit keeps its quota limits', async () => {
  const model = await readSession(place('synthetic-quota-limits'));

  expect(lineOf(model, 'err')).toMatchObject({ kind: 'api-error', quotaLimits: { status: 'rejected', rateLimitType: 'five_hour', resetsAt: 1791900000 } });
});

test('a retry line keeps its attempt and the most attempts', async () => {
  const model = await readSession(place('retry'));

  expect(lineOf(model, uuidOn('retry', 23))).toMatchObject({ kind: 'retry', retryAttempt: 1, maxRetries: 10 });
});

test('the last tool call before a wait is the question that waits for its answer', async () => {
  const model = await readSession(place('question-wait'));
  const message = fixtureLine('question-wait', 29).message as { content: Array<{ input: unknown }> };

  expect(model.lastToolCall).toMatchObject({ name: 'AskUserQuestion', line: uuidOn('question-wait', 29), answered: false });
  expect(model.lastToolCall?.input).toEqual(message.content[0]?.input);
});

test('keeps the fields that other areas read', async () => {
  const model = await readSession(place('app'));
  const values = (key: string, ...lineNumbers: number[]): unknown[] => lineNumbers.map((lineNumber) => fixtureLine('app', lineNumber)[key]);
  const usage = { input_tokens: 2, output_tokens: 7280, cache_creation_input_tokens: 15345, cache_read_input_tokens: 35716 };
  const messageId = (fixtureLine('app', 12).message as { id: string }).id;

  expect(model).toMatchObject({
    entrypoint: 'claude-desktop',
    cwd: fixtureLine('app', 4).cwd,
    customTitles: values('customTitle', 11, 18, 35, 58),
    aiTitles: values('aiTitle', 1, 10, 19, 36, 59),
    queue: [
      { operation: 'enqueue', timestamp: fixtureLine('app', 2).timestamp, content: fixtureLine('app', 2).content },
      { operation: 'dequeue', timestamp: fixtureLine('app', 3).timestamp },
      { operation: 'enqueue', timestamp: fixtureLine('app', 49).timestamp, content: fixtureLine('app', 49).content },
      { operation: 'dequeue', timestamp: fixtureLine('app', 50).timestamp },
    ],
  });
  expect(lineOf(model, uuidOn('app', 12))).toMatchObject({ messageId, usage });
  expect(lineOf(model, uuidOn('app', 15))).toMatchObject({ messageId, usage });
  expect(lineOf(model, uuidOn('app', 8))).toMatchObject({ kind: 'attachment', attachmentType: 'skill_listing' });
  expect(lineOf(model, uuidOn('app', 61))).toMatchObject({ toolName: 'Edit', toolUseResult: fixtureLine('app', 61).toolUseResult });
  expect(lineOf(model, uuidOn('app', 43))).toMatchObject({ toolName: 'Write', toolUseResult: { ...(fixtureLine('app', 43).toolUseResult as object), type: 'create' } });
  expect(lineOf(model, uuidOn('app', 40)).toolName).toBe('Read');
  expect(lineOf(model, uuidOn('app', 40))).not.toHaveProperty('toolUseResult');
  expect(model.lastToolCall).toMatchObject({ name: 'Edit', line: uuidOn('app', 60), answered: true });
});

test('keeps the folder of the last relocated line', async () => {
  const model = await readSession(place('synthetic-relocated'));

  expect(model.relocatedCwd).toBe('C:\\work\\app3');
});

test('maps each Subagent file to the Agent tool call of its parent', async () => {
  const model = await readSession(place('subagents'));
  const subagentFile = path.join(fixtures, 'subagents', 'subagents', 'agent-ae777526017f44e9c.jsonl');
  const meta = JSON.parse(fs.readFileSync(subagentFile.replace(/\.jsonl$/, '.meta.json'), 'utf8'));
  const subagents = model.subagents.map(({ lines, file: _file, ...subagent }) => ({ ...subagent, lines: lines.map((line) => line.uuid) }));

  expect(meta.toolUseId).toBe((fixtureLine('subagents', 36).message as { content: Array<{ id: string }> }).content[0]?.id);
  expect(subagents).toEqual([
    {
      agentId: 'ae777526017f44e9c',
      toolUseId: meta.toolUseId,
      callLine: uuidOn('subagents', 36),
      parentAgentId: null,
      agentType: meta.agentType,
      description: meta.description,
      lines: fixtureLines(subagentFile).flatMap((line) => (typeof line.uuid === 'string' ? [line.uuid] : [])),
    },
  ]);
  expect(model.subagents[0]?.file).toBe(path.join(projectDir, sessionId, 'subagents', 'agent-ae777526017f44e9c.jsonl'));
});

test('maps a nested Subagent to its parent Subagent', async () => {
  const model = await readSession(place('synthetic-nested-subagents'));
  const subagents = model.subagents.map(({ lines, file: _file, ...subagent }) => ({ ...subagent, lines: lines.map((line) => line.uuid) }));

  expect(subagents).toEqual([
    { agentId: 'a1', toolUseId: 'toolu_A1', callLine: 'r1', parentAgentId: null, agentType: 'Explore', description: 'Find the parsers', lines: ['a1-u1', 'a1-r1', 'a1-tr1', 'a1-r2'] },
    { agentId: 'a2', toolUseId: 'toolu_A2', callLine: 'a1-r1', parentAgentId: 'a1', agentType: 'general-purpose', description: 'Read the old parser', lines: ['a2-u1', 'a2-r1'] },
    { agentId: 'a3', toolUseId: 'toolu_A3', callLine: 'r1b', parentAgentId: null, lines: ['a3-u1', 'a3-r1'] },
  ]);
  expect(model.subagents[0]?.file).toBe(path.join(projectDir, sessionId, 'subagents', 'agent-a1.jsonl'));
});

const newRoot = (owner: string): string =>
  [
    { type: 'user', uuid: 'n1', parentUuid: null, sessionId: owner, message: { role: 'user', content: 'Start again.' }, origin: { kind: 'human' } },
    { type: 'assistant', uuid: 'n2', parentUuid: 'n1', sessionId: owner, message: { id: 'msg_n2', role: 'assistant', content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn' } },
    { type: 'last-prompt', leafUuid: 'n2', sessionId: owner },
  ]
    .map((item) => `${JSON.stringify(item)}\n`)
    .join('');

test('a side path with parallel tool calls is one side path', async () => {
  const file = place('parallel');
  fs.appendFileSync(file, `\n${newRoot(sessionId)}`);
  const model = await readSession(file);

  expect(model.mainLine).toEqual(['n1', 'n2']);
  expect(model.sidePaths).toEqual([{ leavesAt: null, lines: uuidsIn('parallel', [1, 33]) }]);
  expect(model.turns.filter((turn) => turn.sidePath).map((turn) => turn.lines)).toEqual([uuidsIn('parallel', [1, 33])]);
});

test('an older transcript of an app rewind with parallel tool calls is one side path', async () => {
  const older = path.join(projectDir, '5e55a0f1-0000-4000-8000-000000000021.jsonl');
  fs.copyFileSync(path.join(fixtures, 'parallel.jsonl'), older);
  const newest = path.join(projectDir, '5e55a0f1-0000-4000-8000-000000000022.jsonl');
  fs.writeFileSync(newest, newRoot('5e55a0f1-0000-4000-8000-000000000022'));

  const model = await readSession(newest, { olderFiles: [older] });

  expect(model.mainLine).toEqual(['n1', 'n2']);
  expect(model.sidePaths).toEqual([{ leavesAt: null, lines: uuidsIn('parallel', [1, 33]) }]);
});

test('the older transcripts of an app rewind join the model as side paths, and the main line comes from the newest transcript', async () => {
  const prompt = (uuid: string, parentUuid: string | null, owner: string, text: string): Record<string, unknown> => ({
    type: 'user',
    uuid,
    parentUuid,
    sessionId: owner,
    entrypoint: 'claude-desktop',
    message: { role: 'user', content: text },
    origin: { kind: 'human' },
  });
  const reply = (uuid: string, parentUuid: string, owner: string): Record<string, unknown> => ({
    type: 'assistant',
    uuid,
    parentUuid,
    sessionId: owner,
    message: { id: `msg_${uuid}`, role: 'assistant', content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn' },
  });
  const write = (owner: string, own: Array<Record<string, unknown>>): string => {
    const file = path.join(projectDir, `${owner}.jsonl`);
    fs.writeFileSync(file, [prompt('a1', null, owner, 'Start the work.'), reply('a2', 'a1', owner), ...own].map((item) => `${JSON.stringify(item)}\n`).join(''));
    return file;
  };
  const [first, second, newest] = ['5e55a0f1-0000-4000-8000-000000000011', '5e55a0f1-0000-4000-8000-000000000012', '5e55a0f1-0000-4000-8000-000000000013'];
  const firstFile = write(first, [prompt('a3', 'a2', first, 'The first way.'), reply('a4', 'a3', first)]);
  const secondFile = write(second, [prompt('b3', 'a2', second, 'The second way.'), reply('b4', 'b3', second)]);
  const newestFile = write(newest, [prompt('c3', 'a2', newest, 'The third way.'), reply('c4', 'c3', newest)]);

  const model = await readSession(newestFile, { olderFiles: [firstFile, secondFile] });

  expect(model.mainLine).toEqual(['a1', 'a2', 'c3', 'c4']);
  expect(uuids(model)).toEqual(['a1', 'a2', 'c3', 'c4', 'a3', 'a4', 'b3', 'b4']);
  expect(model.sidePaths).toEqual([
    { leavesAt: 'a2', lines: ['a3', 'a4'] },
    { leavesAt: 'a2', lines: ['b3', 'b4'] },
  ]);
  expect(model.turns.map((turn) => [turn.start, turn.sidePath])).toEqual([
    ['a1', false],
    ['c3', false],
    ['a3', true],
    ['b3', true],
  ]);
});

test('the output of a ! command that asks for a reply is command output, also when its line has a human origin', async () => {
  const file = path.join(projectDir, `${sessionId}.jsonl`);
  const line = (uuid: string, parentUuid: string | null, content: string, extra: Record<string, unknown> = {}): string =>
    JSON.stringify({ type: 'user', uuid, parentUuid, sessionId, timestamp: '2026-11-07T10:00:00.000Z', message: { role: 'user', content }, ...extra });
  fs.writeFileSync(file, [line('a1', null, '<bash-input>echo hi</bash-input>'), line('a2', 'a1', '<bash-stdout>hi</bash-stdout><bash-stderr></bash-stderr>', { origin: { kind: 'human' } })].join('\n') + '\n');

  const model = await readSession(file);

  expect(model.lines.map((item) => item.kind)).toEqual(['command', 'command-output']);
});

const transcripts = path.join(fixtures, '..');

const mainFixtures = (folder: string): string[] =>
  fs
    .readdirSync(folder, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory() ? (entry.name === 'subagents' ? [] : mainFixtures(path.join(folder, entry.name))) : entry.name.endsWith('.jsonl') ? [path.join(folder, entry.name)] : [],
    );

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function piecesOf(text: string, random: () => number): string[] {
  const lines = text.split(/(?<=\n)/);
  const count = 2 + Math.floor(random() * 4);
  const cuts = [...new Set(Array.from({ length: count - 1 }, () => Math.floor(random() * (lines.length + 1))))].sort((a, b) => a - b);
  const ends = [...cuts, lines.length];
  return [0, ...cuts].map((from, index) => lines.slice(from, ends[index]).join(''));
}

type Growing = { file: string; pieces: string[] };

function grown(source: string, target: string, random: () => number): Growing[] {
  const folder = source.slice(0, -'.jsonl'.length);
  const own = target.slice(0, -'.jsonl'.length);
  if (fs.existsSync(folder)) fs.cpSync(folder, own, { recursive: true, filter: (item) => !item.endsWith('.jsonl') });
  const agents = fs.existsSync(path.join(folder, 'subagents')) ? fs.readdirSync(path.join(folder, 'subagents')).filter((name) => name.endsWith('.jsonl')) : [];
  return [
    { file: target, pieces: piecesOf(fs.readFileSync(source, 'utf8'), random) },
    ...agents.map((name) => ({ file: path.join(own, 'subagents', name), pieces: piecesOf(fs.readFileSync(path.join(folder, 'subagents', name), 'utf8'), random) })),
  ];
}

async function growAndCompare(file: string, options: ReadOptions, growing: Growing[]): Promise<void> {
  const cache = createSessionCache();
  const held: Array<{ model: SessionModel; snapshot: SessionModel }> = [];
  const steps = Math.max(...growing.map((item) => item.pieces.length));
  for (let step = 0; step < steps; step++) {
    for (const item of growing) fs.appendFileSync(item.file, item.pieces[step] ?? '');
    const model = await cache.read(file, options);
    expect(model).toStrictEqual(buildSession(file, options));
    held.push({ model, snapshot: structuredClone(model) });
  }
  for (const { model, snapshot } of held) expect(model).toStrictEqual(snapshot);
}

function countReads(): Map<string, { opens: number; bytes: number }> {
  const counts = new Map<string, { opens: number; bytes: number }>();
  const open = fsp.open;
  vi.spyOn(fsp, 'open').mockImplementation(async (target, flags, mode) => {
    const handle = await open(target, flags, mode);
    const count = counts.get(String(target)) ?? { opens: 0, bytes: 0 };
    counts.set(String(target), count);
    count.opens++;
    const read = handle.read.bind(handle) as (buffer: Buffer, offset: number, length: number, position: number) => Promise<{ bytesRead: number; buffer: Buffer }>;
    Object.assign(handle, {
      read: async (buffer: Buffer, offset: number, length: number, position: number) => {
        const result = await read(buffer, offset, length, position);
        count.bytes += result.bytesRead;
        return result;
      },
    });
    return handle;
  });
  return counts;
}

test('a model read through the cache, whole or built up as the transcript and its Subagent files grow, equals a fresh build of the same bytes, and an earlier model never changes', async () => {
  const random = seeded(20261111);
  const found = mainFixtures(transcripts);
  expect(found.length).toBeGreaterThan(40);
  for (const [index, source] of found.entries()) {
    const whole = path.join(tmp, `whole-${index}`, `${sessionId}.jsonl`);
    fs.mkdirSync(path.dirname(whole), { recursive: true });
    fs.copyFileSync(source, whole);
    if (fs.existsSync(source.slice(0, -'.jsonl'.length))) fs.cpSync(source.slice(0, -'.jsonl'.length), whole.slice(0, -'.jsonl'.length), { recursive: true });
    expect(await createSessionCache().read(whole), source).toStrictEqual(buildSession(whole));

    const users = [...fs.readFileSync(source, 'utf8').matchAll(/"type":"user".*?"uuid":"([^"]+)"/g)].map((match) => match[1] ?? '');
    const file = path.join(tmp, `grow-${index}`, `${sessionId}.jsonl`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await growAndCompare(file, { sentPrompts: new Set(users.filter((_, at) => at % 2 === 0)) }, grown(source, file, random));
  }
});

test('a model with older transcripts of an app rewind, built up as both files grow, equals a fresh build of the same bytes', async () => {
  const random = seeded(7);
  const older = path.join(projectDir, '5e55a0f1-0000-4000-8000-000000000031.jsonl');
  const file = path.join(projectDir, '5e55a0f1-0000-4000-8000-000000000032.jsonl');
  await growAndCompare(file, { olderFiles: [older] }, [...grown(path.join(fixtures, 'cli-rewind.jsonl'), older, random), ...grown(path.join(fixtures, 'compaction.jsonl'), file, random)]);
});

test('six reads of one Session at the same time parse its transcript once and share one model', async () => {
  const file = place('subagents');
  const reads = countReads();
  const cache = createSessionCache();

  const models = await Promise.all(Array.from({ length: 6 }, () => cache.read(file)));

  expect(reads.get(file)?.opens).toBe(1);
  expect(new Set(models).size).toBe(1);
  expect(await cache.read(file)).toBe(models[0]);
  expect(reads.get(file)?.opens).toBe(1);
});

test('after an append, the next read returns the new lines and reads only the new bytes', async () => {
  const file = place('parallel');
  const cache = createSessionCache();
  await cache.read(file);
  const reads = countReads();
  const added = `\n${newRoot(sessionId)}`;
  fs.appendFileSync(file, added);

  const model = await cache.read(file);

  expect(model.mainLine).toEqual(['n1', 'n2']);
  expect(model).toStrictEqual(buildSession(file));
  expect(reads.get(file)?.bytes).toBeLessThanOrEqual(Buffer.byteLength(added) + 256);
});

test('a model from before an append stays as it was after the append and the next read', async () => {
  const file = path.join(projectDir, `${sessionId}.jsonl`);
  fs.writeFileSync(file, newRoot(sessionId));
  const cache = createSessionCache();
  const before = await cache.read(file);
  const snapshot = structuredClone(before);
  fs.appendFileSync(
    file,
    [
      { type: 'user', uuid: 'm1', parentUuid: null, sessionId, message: { role: 'user', content: 'Another start.' }, origin: { kind: 'human' } },
      { type: 'last-prompt', leafUuid: 'm1', sessionId },
    ]
      .map((item) => `${JSON.stringify(item)}\n`)
      .join(''),
  );

  const after = await cache.read(file);

  expect(after.mainLine).toEqual(['m1']);
  expect(lineOf(after, 'n2').sidePath).toBe(true);
  expect(lineOf(before, 'n2').sidePath).toBe(false);
  expect(before).toStrictEqual(snapshot);
});

test('a Session with large Subagent files gives its main part first, also to a reader that comes while they load', async () => {
  const file = path.join(projectDir, `${sessionId}.jsonl`);
  fs.writeFileSync(file, newRoot(sessionId));
  const folder = path.join(projectDir, sessionId, 'subagents');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'agent-a1.jsonl'), newRoot(sessionId));
  const cache = createSessionCache({ bytes: 1024 * 1024, idleMs: 60_000, loads: 2, mainFirst: 0 });
  const told: string[] = [];
  let late: Promise<SessionModel> | undefined;

  const model = await cache.read(file, {
    onMain: (main) => {
      told.push(`${main.lines.length} lines, ${main.subagents.length} Subagents`);
      late = cache.read(file, { onMain: (again) => told.push(again === main ? 'the same' : 'another') });
    },
  });
  await cache.read(file, { onMain: () => told.push('again') });

  expect(told).toEqual(['2 lines, 0 Subagents', 'the same']);
  expect(model.subagents).toHaveLength(1);
  expect(await late).toBe(model);
  expect(model).toStrictEqual(buildSession(file));
});

test('a line that is still being written joins the model once it is whole', async () => {
  const file = path.join(projectDir, `${sessionId}.jsonl`);
  const text = newRoot(sessionId);
  const cut = text.indexOf('msg_n2');
  fs.writeFileSync(file, text.slice(0, cut));
  const cache = createSessionCache();

  expect(uuids(await cache.read(file))).toEqual(['n1']);
  fs.appendFileSync(file, text.slice(cut));
  const model = await cache.read(file);

  expect(uuids(model)).toEqual(['n1', 'n2']);
  expect(model).toStrictEqual(buildSession(file));
});

test('a new sent Prompt changes the kind of a line that the cache read before', async () => {
  const file = place('sdk-ts');
  const cache = createSessionCache();
  const kinds = async (sentPrompts: ReadonlySet<string>): Promise<string[]> => (await cache.read(file, { sentPrompts })).lines.filter((line) => line.type === 'user').map((line) => line.kind);

  expect(await kinds(new Set())).toEqual(['user', 'tool-result', 'task-notification', 'tool-result', 'user']);
  expect(await kinds(new Set([uuidOn('sdk-ts', 3), 'not-in-the-file']))).toEqual(['prompt', 'tool-result', 'task-notification', 'tool-result', 'user']);
  expect(await kinds(new Set([uuidOn('sdk-ts', 3), uuidOn('sdk-ts', 42)]))).toEqual(['prompt', 'tool-result', 'task-notification', 'tool-result', 'prompt']);
  expect(await kinds(new Set([uuidOn('sdk-ts', 42)]))).toEqual(['user', 'tool-result', 'task-notification', 'tool-result', 'prompt']);
});

test('the cache drops the least recently read Sessions above its byte limit and always keeps the newest', async () => {
  const files = [1, 2, 3].map((n) => {
    const file = path.join(projectDir, `5e55a0f1-0000-4000-8000-00000000010${n}.jsonl`);
    fs.copyFileSync(path.join(fixtures, 'app.jsonl'), file);
    return file;
  });
  const [a = '', b = '', c = ''] = files;
  const reads = countReads();
  const cache = createSessionCache({ bytes: fs.statSync(a).size * 2, idleMs: 60_000, loads: 2 });

  for (const file of [a, b, c, b, a]) await cache.read(file);

  expect(files.map((file) => reads.get(file)?.opens)).toEqual([2, 1, 1]);

  const small = createSessionCache({ bytes: 1, idleMs: 60_000, loads: 2 });
  await small.read(c);
  await small.read(c);
  expect(reads.get(c)?.opens).toBe(2);
});

test('the cache drops a Session that nobody read for a while', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const file = place('app');
  const reads = countReads();
  const cache = createSessionCache({ bytes: 400 * 1024 * 1024, idleMs: 1000, loads: 2 });

  await cache.read(file);
  vi.advanceTimersByTime(999);
  await cache.read(file);
  expect(reads.get(file)?.opens).toBe(1);
  vi.advanceTimersByTime(1001);
  await cache.read(file);
  expect(reads.get(file)?.opens).toBe(2);
});

test('a read of a 60 MB transcript never holds the event loop for long, equals a fresh build, and a read after an append is quick', async () => {
  const file = path.join(projectDir, `${sessionId}.jsonl`);
  writeLongTranscript(file, 1800, sessionId);
  expect(fs.statSync(file).size).toBeGreaterThan(60 * 1024 * 1024);
  const cache = createSessionCache();
  let longest = 0;
  let last = performance.now();
  let ticking = true;
  const tick = (): void => {
    const now = performance.now();
    longest = Math.max(longest, now - last);
    last = now;
    if (ticking) setImmediate(tick);
  };
  setImmediate(tick);

  const model = await cache.read(file);
  ticking = false;

  expect(longest).toBeLessThan(1000);
  expect(model).toStrictEqual(buildSession(file));
  fs.appendFileSync(file, newRoot(sessionId));
  const started = performance.now();
  expect((await cache.read(file)).mainLine).toEqual(['n1', 'n2']);
  expect(performance.now() - started).toBeLessThan(2000);
});

