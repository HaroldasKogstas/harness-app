import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { SessionModel } from '@harness/extension-api';
import { readSession } from '../server/src/transcript/reader.ts';
import { madeUpIds, scrubLines } from './fixture.ts';

const transcript = [
  {
    type: 'user',
    uuid: '10000000-0000-4000-8000-000000000001',
    timestamp: '2026-10-31T12:00:00.000Z',
    cwd: 'C:\\Users\\RealName\\Projects\\Secret',
    message: { role: 'user', content: 'Read Secret notes, key sk-ant-api03' },
  },
  {
    type: 'assistant',
    uuid: '10000000-0000-4000-8000-000000000002',
    parentUuid: '10000000-0000-4000-8000-000000000001',
    message: {
      model: 'claude-opus-5-5',
      content: [
        { type: 'text', text: 'Reading it.' },
        { type: 'tool_use', id: 'toolu_01', name: 'Read', input: { file_path: 'C:\\Users\\RealName\\Projects\\Secret\\notes.md' } },
      ],
      usage: { input_tokens: 12, output_tokens: 34 },
    },
    isSidechain: false,
  },
];

const source = transcript.map((line) => JSON.stringify(line)).join('\n') + '\n';

const scrubbed = (lines: unknown[]) =>
  scrubLines(lines.map((line) => JSON.stringify(line)).join('\n'))
    .split('\n')
    .map((line) => JSON.parse(line));

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-fixture-'));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('replaces all the text and keeps the structure', () => {
  const [user, assistant] = scrubLines(source)
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line));

  expect(user.type).toBe('user');
  expect(user.uuid).toBe('10000000-0000-4000-8000-000000000001');
  expect(user.timestamp).toBe('2026-10-31T12:00:00.000Z');
  expect(user.message.role).toBe('user');
  expect(user.message.content).toHaveLength('Read Secret notes, key sk-ant-api03'.length);
  expect(user.message.content).toMatch(/^[A-Z][a-z]{3} [A-Z][a-z]{5} [a-z]{5}, [a-z]{3} [a-z]{2}-[a-z]{3}-[a-z]{3}\d\d$/);
  expect(assistant.parentUuid).toBe(user.uuid);
  expect(assistant.message.model).toBe('claude-opus-5-5');
  expect(assistant.message.content.map((block: { type: string }) => block.type)).toEqual(['text', 'tool_use']);
  expect(assistant.message.content[1].name).toBe('Read');
  expect(assistant.message.content[1].input.file_path.startsWith(`${user.cwd}\\`)).toBe(true);
  expect(assistant.message.usage).toEqual({ input_tokens: 12, output_tokens: 34 });
  expect(assistant.isSidechain).toBe(false);
  expect(JSON.stringify([user, assistant])).not.toMatch(/RealName|Secret|notes|Reading|sk-ant/);
});

test('replaces the name, id, and status values in a tool input, and keeps the name of a built-in tool', () => {
  const [line] = scrubbed([
    {
      type: 'assistant',
      uuid: '10000000-0000-4000-8000-000000000003',
      message: { content: [{ type: 'tool_use', id: 'toolu_02', name: 'TaskCreate', input: { name: 'Secret plan', id: 'secret-id', status: 'Secretly done' } }] },
    },
  ]);
  const call = line.message.content[0];

  expect(call).toMatchObject({ type: 'tool_use', id: 'toolu_02', name: 'TaskCreate' });
  expect(Object.keys(call.input)).toEqual(['name', 'id', 'status']);
  expect(JSON.stringify(call.input)).not.toMatch(/Secret|secret|done/);
});

test('keeps the source Session ID and the source message of a copied line, so that a copy keeps its link', () => {
  const forkedFrom = { sessionId: '5e55a0f1-0000-4000-8000-000000000001', messageUuid: '10000000-0000-4000-8000-000000000008' };
  const [line] = scrubbed([
    { type: 'user', uuid: '10000000-0000-4000-8000-000000000008', sessionId: '5e55a0f1-0000-4000-8000-000000000002', forkedFrom, message: { role: 'user', content: 'Secret plan' } },
  ]);

  expect(line.forkedFrom).toEqual(forkedFrom);
});

test('keeps the status of a rate limit event of a recorded run, which the engine driver reads for a Limit stop', () => {
  const [record] = scrubbed([{ dir: 'out', line: { type: 'rate_limit_event', rate_limit_info: { status: 'rejected', rateLimitType: 'five_hour' } } }]);

  expect(record.line.rate_limit_info.status).toBe('rejected');
});

test('keeps the type of a tool result, such as create for a new file, and replaces its other values', () => {
  const [line] = scrubbed([
    {
      type: 'user',
      uuid: '10000000-0000-4000-8000-000000000007',
      message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_05', content: 'File created.' }] },
      toolUseResult: { type: 'create', filePath: 'C:\\Users\\Someone\\Secret\\notes.md', content: 'Secret notes' },
    },
  ]);

  expect(line.toolUseResult.type).toBe('create');
  expect(JSON.stringify(line.toolUseResult)).not.toMatch(/Someone|Secret|notes/);
});

test('replaces the object keys that are data, such as the file paths of a snapshot, and keeps the field names', () => {
  const [line] = scrubbed([
    {
      type: 'file-history-snapshot',
      messageId: '10000000-0000-4000-8000-000000000004',
      snapshot: {
        trackedFileBackups: {
          'C:\\Users\\Someone\\Secret\\notes.md': { backupFileName: 'secret@v1', version: 1 },
          'src/secret.ts': { backupFileName: null, version: 2 },
        },
      },
    },
  ]);
  const backups = line.snapshot.trackedFileBackups;

  expect(line.messageId).toBe('10000000-0000-4000-8000-000000000004');
  expect(Object.keys(backups)).toHaveLength(2);
  expect(Object.keys(backups).join('|')).not.toMatch(/Someone|Secret|secret|notes/);
  expect(Object.values(backups)).toEqual([
    { backupFileName: expect.stringMatching(/^[a-z]{6}@[a-z]\d$/), version: 1 },
    { backupFileName: null, version: 2 },
  ]);
});

test('replaces the names of MCP servers, plugins, skills, and agents, and all but the mcp__ marker of an MCP tool name', () => {
  const [init, reply] = scrubbed([
    {
      t: 10,
      dir: 'out',
      line: {
        type: 'system',
        subtype: 'init',
        session_id: '10000000-0000-4000-8000-000000000005',
        apiKeySource: 'none',
        mcp_servers: [{ name: 'Secret Mail', status: 'connected' }],
        plugins: [{ name: 'secret-plugin', version: '1.0.0' }],
        skills: ['secret-skill'],
        agents: ['secret-agent'],
      },
    },
    {
      dir: 'transcript',
      line: {
        type: 'assistant',
        uuid: '10000000-0000-4000-8000-000000000006',
        message: {
          content: [
            { type: 'tool_use', id: 'toolu_03', name: 'mcp__Secret_Mail__send_secret', input: {} },
            { type: 'tool_use', id: 'toolu_04', name: 'Agent', input: { subagent_type: 'secret-agent' } },
          ],
        },
      },
    },
  ]);
  const [mcpCall, agentCall] = reply.line.message.content;

  expect(init).toMatchObject({ t: 10, dir: 'out', line: { type: 'system', subtype: 'init', session_id: '10000000-0000-4000-8000-000000000005', apiKeySource: 'none' } });
  expect(reply).toMatchObject({ dir: 'transcript', line: { type: 'assistant', uuid: '10000000-0000-4000-8000-000000000006' } });
  expect(mcpCall).toMatchObject({ type: 'tool_use', id: 'toolu_03' });
  expect(mcpCall.name).toMatch(/^mcp__[A-Z][a-z]{5}_[A-Z][a-z]{3}__[a-z]{4}_[a-z]{6}$/);
  expect(agentCall.name).toBe('Agent');
  expect(JSON.stringify([init, reply])).not.toMatch(/Secret|secret|Mail|send/);
});

function fixtureTool(from: string, to: string): { status: number | null; stderr: string } {
  const tool = path.join(tmp, 'repo', 'tools', 'fixture.ts');
  fs.mkdirSync(path.dirname(tool), { recursive: true });
  fs.copyFileSync(path.join(import.meta.dirname, 'fixture.ts'), tool);
  return spawnSync(process.execPath, [tool, from, to], { encoding: 'utf8', windowsHide: true });
}

test('copies a transcript into a fixture file in test/fixtures, and only reads the source file', () => {
  const from = path.join(tmp, 'real.jsonl');
  fs.writeFileSync(from, source);
  fs.chmodSync(from, 0o444);
  const before = fs.statSync(from).mtimeMs;

  const result = fixtureTool(from, path.join('transcripts', 'copy.jsonl'));

  expect(result.status).toBe(0);
  expect(fs.readFileSync(from, 'utf8')).toBe(source);
  expect(fs.statSync(from).mtimeMs).toBe(before);
  expect(fs.readFileSync(path.join(tmp, 'repo', 'test', 'fixtures', 'transcripts', 'copy.jsonl'), 'utf8')).toBe(madeUpIds(scrubLines(source)));
});

test('the tool replaces each ID with a made-up ID of the same form, and the same ID always gets the same made-up ID', () => {
  const first = { uuid: '3f9a1c52-6d7e-4b80-9a14-e2c5d8f7b0a6', requestId: 'req_011CZ8hTqLw3NdVx5KpRmYuE', message: { id: 'msg_01Jx7QvLr2TnYc9WdKp4HsBm', content: [{ id: 'toolu_01' }] } };
  const [one, two] = madeUpIds(`${JSON.stringify(first)}\n${JSON.stringify({ parentUuid: first.uuid })}`)
    .split('\n')
    .map((line) => JSON.parse(line));

  expect(one.uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  expect(one.requestId).toMatch(/^req_[0-9A-Za-z]{24}$/);
  expect(one.message.id).toMatch(/^msg_[0-9A-Za-z]{24}$/);
  expect([one.uuid, one.requestId, one.message.id]).not.toEqual([first.uuid, first.requestId, first.message.id]);
  expect(one.message.content[0].id).toBe('toolu_01');
  expect(two.parentUuid).toBe(one.uuid);
});

test('refuses a target outside test/fixtures, and writes nothing', () => {
  const from = path.join(tmp, 'real.jsonl');
  fs.writeFileSync(from, source);

  for (const to of [path.join(tmp, 'elsewhere', 'copy.jsonl'), path.join('..', 'copy.jsonl')]) {
    const result = fixtureTool(from, to);

    expect(result.status, to).toBe(1);
    expect(result.stderr).toMatch(/test.fixtures/);
  }
  expect(fs.existsSync(path.join(tmp, 'elsewhere'))).toBe(false);
  expect(fs.existsSync(path.join(tmp, 'repo', 'test', 'copy.jsonl'))).toBe(false);
});

test('refuses a target that is the source file in another case, and writes nothing', () => {
  const from = path.join(tmp, 'repo', 'test', 'fixtures', 'transcripts', 'real.jsonl');
  fs.mkdirSync(path.dirname(from), { recursive: true });
  fs.writeFileSync(from, source);

  const result = fixtureTool(from, path.join('TRANSCRIPTS', 'REAL.JSONL'));

  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(/source/);
  expect(fs.readFileSync(from, 'utf8')).toBe(source);
});

const readerFixtures = path.join(import.meta.dirname, '..', 'test', 'fixtures', 'transcripts', 'reader');

const toolNameShape = (name: string | undefined): string | null => (name === undefined ? null : name.startsWith('mcp__') ? 'mcp__' : name);

function structureOf(model: SessionModel): unknown {
  return {
    lines: model.lines.map((line) => [line.uuid, line.parent, line.kind, line.sidePath, toolNameShape(line.toolName)]),
    mainLine: model.mainLine,
    sidePaths: model.sidePaths,
    turns: model.turns,
    subagents: model.subagents.map((subagent) => [subagent.agentId, subagent.toolUseId, subagent.callLine, subagent.parentAgentId, subagent.lines.map((line) => line.kind)]),
    lastToolCall: model.lastToolCall === null ? null : [model.lastToolCall.id, toolNameShape(model.lastToolCall.name), model.lastToolCall.answered],
    queue: model.queue.map((operation) => operation.operation),
  };
}

function copyTree(from: string, to: string, edit: (text: string) => string): void {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name);
    if (entry.isDirectory()) copyTree(source, path.join(to, entry.name), edit);
    else fs.writeFileSync(path.join(to, entry.name), entry.name.endsWith('.jsonl') ? edit(fs.readFileSync(source, 'utf8')) : fs.readFileSync(source));
  }
}

test('a fixture keeps all that the transcript reader reads', async () => {
  const sessionId = '5e55a0f1-0000-4000-8000-000000000001';
  const options = { sentPrompts: new Set(['s-p1', 's-p2']) };
  const names = fs.readdirSync(readerFixtures).filter((name) => name.endsWith('.jsonl'));
  expect(names.length).toBeGreaterThan(5);
  for (const name of names) {
    const read = async (folder: string, edit: (text: string) => string): Promise<SessionModel> => {
      const project = path.join(tmp, folder, name);
      const file = path.join(project, `${sessionId}.jsonl`);
      fs.mkdirSync(project, { recursive: true });
      fs.writeFileSync(file, edit(fs.readFileSync(path.join(readerFixtures, name), 'utf8')));
      const sessionFolder = path.join(readerFixtures, name.slice(0, -'.jsonl'.length));
      if (fs.existsSync(sessionFolder)) copyTree(sessionFolder, path.join(project, sessionId), edit);
      return readSession(file, options);
    };

    const scrubbed = await read('scrubbed', scrubLines);

    expect(structureOf(scrubbed), name).toEqual(structureOf(await read('source', (text) => text)));
  }
});

const fixtureCopies = [
  path.join('runs', 'hello.jsonl'),
  path.join('runs', 'usage.jsonl'),
  path.join('transcripts', 'hello.jsonl'),
  ...fs
    .readdirSync(readerFixtures, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.jsonl?$/.test(name) && !name.startsWith('synthetic-'))
    .map((name) => path.join('transcripts', 'reader', name)),
];

const lorem = 'loremipsumdolorsitametconsecteturadipiscingelitseddoeiusmodtemporincididuntutlaboreetdoloremagnaaliqua';

function isFiller(word: string): boolean {
  const letters = word.replace(/\p{N}/gu, '').toLowerCase();
  const digits = word.replace(/\p{L}/gu, '');
  const counting = [...digits].every((digit, index) => /\d/.test(digit) && (index === 0 || (Number(digits[index - 1]) + 1) % 10 === Number(digit)));
  return counting && lorem.repeat(Math.ceil(letters.length / lorem.length) + 1).includes(letters);
}

const wordsOf = (text: string): string[] => text.match(/[\p{L}\p{N}]+/gu) ?? [];

function* replacedWords(before: unknown, after: unknown): Generator<string> {
  if (typeof before === 'string' && typeof after === 'string') {
    const out = wordsOf(after);
    for (const [index, word] of wordsOf(before).entries()) if (word !== out[index]) yield word;
  } else if (before !== null && typeof before === 'object' && after !== null && typeof after === 'object') {
    const out = Object.entries(after);
    for (const [index, [key, value]] of Object.entries(before).entries()) {
      yield* replacedWords(key, out[index]?.[0]);
      yield* replacedWords(value, out[index]?.[1]);
    }
  }
}

const parsed = (line: string): unknown => {
  try {
    return JSON.parse(line);
  } catch {
    return line;
  }
};

test('the fixture copies hold only filler in the places where the tool replaces the text', () => {
  for (const name of fixtureCopies) {
    const lines = fs.readFileSync(path.join(import.meta.dirname, '..', 'test', 'fixtures', name), 'utf8').split('\n');
    const again = scrubLines(lines.join('\n')).split('\n');
    const realWords = lines.flatMap((line, index) => [...replacedWords(parsed(line), parsed(again[index] ?? ''))]).filter((word) => !isFiller(word));

    expect(new Set(realWords), name).toEqual(new Set());
  }
});
