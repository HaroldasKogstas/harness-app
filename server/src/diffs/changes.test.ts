import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { readSession } from '../transcript/reader.ts';
import { diskFile, diskStamp } from './disk.ts';
import { createTurnCounts, fileSides, rewindPreview, sessionChanges } from './changes.ts';
import { diffHunks } from './lines.ts';

type Line = Record<string, unknown>;

let tmp: string;
let work: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-diffs-'));
  work = path.join(tmp, 'work');
  fs.mkdirSync(work);
});

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const sessionId = 'd1ff0000-0000-4000-8000-000000000001';
let second = 0;
const message = (uuid: string, parentUuid: string | null, extra: Line): Line => ({ parentUuid, isSidechain: false, uuid, timestamp: new Date(Date.UTC(2026, 10, 1, 9, 0, second++)).toISOString(), cwd: work, version: '2.1.300', sessionId, ...extra });
const prompt = (uuid: string, parentUuid: string | null, text: string): Line => message(uuid, parentUuid, { type: 'user', message: { role: 'user', content: text }, origin: { kind: 'human' }, promptSource: 'typed' });
const call = (uuid: string, parentUuid: string | null, id: string, name: string): Line => message(uuid, parentUuid, { type: 'assistant', message: { id: `m-${uuid}`, role: 'assistant', content: [{ type: 'tool_use', id, name, input: {} }], stop_reason: 'tool_use' } });
const result = (uuid: string, parentUuid: string, id: string, toolUseResult: Line): Line => message(uuid, parentUuid, { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'done' }] }, toolUseResult });
const reply = (uuid: string, parentUuid: string): Line => message(uuid, parentUuid, { type: 'assistant', message: { id: `m-${uuid}`, role: 'assistant', content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn' } });

const edit = (file: string, before: string, after: string, original: string | null = before): Line => ({ filePath: file, oldString: 'x', newString: 'y', originalFile: original, replaceAll: false, structuredPatch: diffHunks(before, after), userModified: false });
const write = (file: string, before: string | null, content: string): Line => ({ type: before === null ? 'create' : 'update', filePath: file, content, originalFile: before, structuredPatch: diffHunks(before ?? '', content), userModified: false });

async function modelOf(lines: readonly Line[], subagents: Record<string, { toolUseId: string; lines: readonly Line[] }> = {}) {
  const file = path.join(tmp, `${sessionId}.jsonl`);
  fs.writeFileSync(file, lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
  for (const [agentId, subagent] of Object.entries(subagents)) {
    const folder = path.join(tmp, sessionId, 'subagents');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, `agent-${agentId}.jsonl`), subagent.lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
    fs.writeFileSync(path.join(folder, `agent-${agentId}.meta.json`), JSON.stringify({ toolUseId: subagent.toolUseId, agentType: 'general-purpose' }));
  }
  return readSession(file);
}

test('the Session diff goes from the text before the first edit of each file to the file on disk now, with Subagent edits and new files', async () => {
  const a = path.join(work, 'a.ts');
  const b = path.join(work, 'b.ts');
  const c = path.join(work, 'c.ts');
  fs.writeFileSync(a, 'one\nTWO\nthree\nfour\n');
  fs.writeFileSync(b, 'new file\n');
  fs.writeFileSync(c, 'sub\nagent\n');
  const model = await modelOf(
    [
      prompt('p1', null, 'Fix the parser\nwith care'),
      call('c1', 'p1', 'toolu_1', 'Edit'),
      result('r1', 'c1', 'toolu_1', edit(a, 'one\ntwo\nthree\n', 'one\nTWO\nthree\n')),
      call('c2', 'r1', 'toolu_2', 'Write'),
      result('r2', 'c2', 'toolu_2', write(b, null, 'new file\n')),
      call('c3', 'r2', 'toolu_3', 'Agent'),
      result('r3', 'c3', 'toolu_3', { status: 'completed' }),
      reply('e1', 'r3'),
    ],
    { a1: { toolUseId: 'toolu_3', lines: [{ ...call('s1', null, 'toolu_s1', 'Edit'), isSidechain: true, agentId: 'a1' }, { ...result('s2', 's1', 'toolu_s1', edit(c, 'sub\n', 'sub\nagent\n')), isSidechain: true, agentId: 'a1' }] } },
  );

  const changes = sessionChanges(model, diskFile);

  expect(changes.session.map(({ path: file, added, removed, created, subagent, partial }) => ({ file, added, removed, created, subagent, partial }))).toEqual([
    { file: a, added: 2, removed: 1, created: false, subagent: false, partial: false },
    { file: b, added: 1, removed: 0, created: true, subagent: false, partial: false },
    { file: c, added: 1, removed: 0, created: false, subagent: true, partial: false },
  ]);
  expect(changes.session[0]?.hunks[0]?.lines).toEqual([' one', '-two', '+TWO', ' three', '+four']);
  expect(changes.turns).toEqual([expect.objectContaining({ id: 'p1', index: 1, prompt: 'Fix the parser' })]);
  expect(changes.turns[0]?.files.map((file) => file.path)).toEqual([a, b, c]);
});

test('a Turn diff goes from the text before its first edit to the text after its last edit, from the transcript, and lists only the Turns that changed files', async () => {
  const a = path.join(work, 'a.ts');
  fs.writeFileSync(a, 'changed on disk later\n');
  const model = await modelOf([
    prompt('p1', null, 'First'),
    call('c1', 'p1', 'toolu_1', 'Edit'),
    result('r1', 'c1', 'toolu_1', edit(a, 'a\nb\nc\n', 'a\nB\nc\n')),
    call('c2', 'r1', 'toolu_2', 'Edit'),
    result('r2', 'c2', 'toolu_2', edit(a, 'a\nB\nc\n', 'a\nB\nC\n', null)),
    reply('e1', 'r2'),
    prompt('p2', 'e1', 'Only talk'),
    reply('e2', 'p2'),
    prompt('p3', 'e2', 'Third'),
    call('c3', 'p3', 'toolu_3', 'Edit'),
    result('r3', 'c3', 'toolu_3', edit(a, 'a\nB\nC\n', 'A\nB\nC\n', null)),
    reply('e3', 'r3'),
  ]);

  const { turns } = sessionChanges(model, diskFile);

  expect(turns.map((turn) => [turn.id, turn.index])).toEqual([
    ['p1', 1],
    ['p3', 3],
  ]);
  expect(turns[0]?.files[0]?.hunks[0]?.lines).toEqual([' a', '-b', '-c', '+B', '+C']);
  expect(turns[1]?.files[0]?.hunks[0]?.lines).toEqual(['-a', '+A', ' B', ' C']);
  expect([...createTurnCounts(diskFile, diskStamp)(model)]).toEqual([
    ['p1', { files: 1, added: 2, removed: 2 }],
    ['p3', { files: 1, added: 1, removed: 1 }],
  ]);
});

test('a file that has its old text again leaves the Session diff, and a new file that is gone again too', async () => {
  const a = path.join(work, 'a.ts');
  fs.writeFileSync(a, 'same\n');
  const model = await modelOf([
    prompt('p1', null, 'Try'),
    call('c1', 'p1', 'toolu_1', 'Edit'),
    result('r1', 'c1', 'toolu_1', edit(a, 'same\n', 'other\n')),
    call('c2', 'r1', 'toolu_2', 'Write'),
    result('r2', 'c2', 'toolu_2', write(path.join(work, 'gone.ts'), null, 'temp\n')),
    reply('e1', 'r2'),
  ]);

  expect(sessionChanges(model, diskFile).session).toEqual([]);
});

test('a file whose first result lacks the full text shows the hunks of its results, marked partial, and a deleted file and a binary file show apart', async () => {
  const big = path.join(work, 'big.ts');
  const gone = path.join(work, 'gone.ts');
  const image = path.join(work, 'logo.bin');
  fs.writeFileSync(big, 'whatever now\n');
  fs.writeFileSync(image, Buffer.from([0, 1, 2, 3, 4]));
  const model = await modelOf([
    prompt('p1', null, 'Go'),
    call('c1', 'p1', 'toolu_1', 'Edit'),
    result('r1', 'c1', 'toolu_1', edit(big, 'x\ny\n', 'x\nY\n', null)),
    call('c2', 'r1', 'toolu_2', 'Edit'),
    result('r2', 'c2', 'toolu_2', edit(gone, 'keep\nme\n', 'keep\n')),
    call('c3', 'r2', 'toolu_3', 'Write'),
    result('r3', 'c3', 'toolu_3', write(image, 'ab', 'abc')),
    call('c4', 'r3', 'toolu_4', 'NotebookEdit'),
    result('r4', 'c4', 'toolu_4', { new_source: 'print(1)', cell_id: 'c1', edit_mode: 'replace' }),
    reply('e1', 'r4'),
  ]);

  const [partial, deleted, binary, ...rest] = sessionChanges(model, diskFile).session;

  expect(partial).toEqual(expect.objectContaining({ path: big, partial: true, added: 1, removed: 1 }));
  expect(deleted).toEqual(expect.objectContaining({ path: gone, deleted: true, added: 0, removed: 2 }));
  expect(binary).toEqual(expect.objectContaining({ path: image, hunks: [], binary: { oldSize: 2, newSize: 5 } }));
  expect(rest).toEqual([]);
});

test('a big file whose results lack the full text is rebuilt back from the disk text, so its Session diff and Turn diffs are whole diffs, and a big file changed later at an edit stays partial', async () => {
  const lines = (change: Record<number, string> = {}): string => Array.from({ length: 40 }, (_, index) => change[index + 1] ?? `line ${index + 1}`).join('\n') + '\n';
  const big = path.join(work, 'big.ts');
  const later = path.join(work, 'later.ts');
  const v0 = lines();
  const v1 = lines({ 5: 'five' });
  const v2 = lines({ 5: 'five', 30: 'thirty' });
  const v3 = lines({ 5: 'FIVE', 30: 'thirty' });
  fs.writeFileSync(big, v3);
  fs.writeFileSync(later, lines({ 5: 'by hand' }));
  const model = await modelOf([
    prompt('p1', null, 'First'),
    call('c1', 'p1', 'toolu_1', 'Edit'),
    result('r1', 'c1', 'toolu_1', edit(big, v0, v1, null)),
    call('c2', 'r1', 'toolu_2', 'Edit'),
    result('r2', 'c2', 'toolu_2', edit(big, v1, v2, null)),
    call('c3', 'r2', 'toolu_3', 'Edit'),
    result('r3', 'c3', 'toolu_3', edit(later, v0, v1, null)),
    reply('e1', 'r3'),
    prompt('p2', 'e1', 'Second'),
    call('c4', 'p2', 'toolu_4', 'Edit'),
    result('r4', 'c4', 'toolu_4', edit(big, v2, v3, null)),
    reply('e2', 'r4'),
  ]);

  const { session, turns } = sessionChanges(model, diskFile);

  expect(session.map(({ path: file, partial, added, removed }) => ({ file, partial, added, removed }))).toEqual([
    { file: big, partial: false, added: 2, removed: 2 },
    { file: later, partial: true, added: 1, removed: 1 },
  ]);
  expect(session[0]?.hunks).toEqual(diffHunks(v0, v3));
  expect(turns.map((turn) => turn.files.map(({ path: file, partial, added, removed }) => ({ file, partial, added, removed })))).toEqual([
    [
      { file: big, partial: false, added: 2, removed: 2 },
      { file: later, partial: true, added: 1, removed: 1 },
    ],
    [{ file: big, partial: false, added: 1, removed: 1 }],
  ]);
  expect([...createTurnCounts(diskFile, diskStamp)(model)]).toEqual([
    ['p1', { files: 2, added: 3, removed: 3 }],
    ['p2', { files: 1, added: 1, removed: 1 }],
  ]);
  expect(fileSides(model, 'session', big, diskFile)).toEqual({ left: v0, right: null, disk: true });
  expect(fileSides(model, 'p2', big, diskFile)).toEqual({ left: v2, right: v3, disk: false });
});

test('a file that another writer changed after the last edit keeps the mark "changed outside this Session", and a file that only Subagents changed has its own mark', async () => {
  const a = path.join(work, 'a.ts');
  const c = path.join(work, 'c.ts');
  fs.writeFileSync(a, 'one\nTWO\nby hand\n');
  fs.writeFileSync(c, 'sub\nagent\n');
  const model = await modelOf(
    [
      prompt('p1', null, 'Go'),
      call('c1', 'p1', 'toolu_1', 'Edit'),
      result('r1', 'c1', 'toolu_1', edit(a, 'one\ntwo\n', 'one\nTWO\n')),
      call('c3', 'r1', 'toolu_3', 'Agent'),
      result('r3', 'c3', 'toolu_3', { status: 'completed' }),
      reply('e1', 'r3'),
    ],
    { a1: { toolUseId: 'toolu_3', lines: [{ ...call('s1', null, 'toolu_s1', 'Edit'), isSidechain: true, agentId: 'a1' }, { ...result('s2', 's1', 'toolu_s1', edit(c, 'sub\n', 'sub\nagent\n')), isSidechain: true, agentId: 'a1' }] } },
  );

  const [byHand, bySubagent] = sessionChanges(model, diskFile).session;

  expect(byHand).toEqual(expect.objectContaining({ path: a, outside: true, subagentOnly: false }));
  expect(bySubagent).toEqual(expect.objectContaining({ path: c, outside: false, subagent: true, subagentOnly: true }));
});

test('the Session diff of a Fork starts at its fork point, its copied Turns are not in the picker, and the edits of a side path count while they stay on disk', async () => {
  const copied = path.join(work, 'copied.ts');
  const side = path.join(work, 'side.ts');
  const own = path.join(work, 'own.ts');
  fs.writeFileSync(copied, 'source edit\n');
  fs.writeFileSync(side, 'side edit\n');
  fs.writeFileSync(own, 'own edit\n');
  const fork = { forkedFrom: { sessionId: 'source-session', messageUuid: 'x' } };
  const model = await modelOf([
    { ...prompt('p1', null, 'Copied'), ...fork },
    { ...call('c1', 'p1', 'toolu_1', 'Edit'), ...fork },
    { ...result('r1', 'c1', 'toolu_1', edit(copied, 'old\n', 'source edit\n')), ...fork },
    { ...reply('e1', 'r1'), ...fork },
    prompt('p2', 'e1', 'Tried this'),
    call('c2', 'p2', 'toolu_2', 'Edit'),
    result('r2', 'c2', 'toolu_2', edit(side, 'old\n', 'side edit\n')),
    reply('e2', 'r2'),
    prompt('p3', 'e1', 'Own work'),
    call('c3', 'p3', 'toolu_3', 'Edit'),
    result('r3', 'c3', 'toolu_3', edit(own, 'old\n', 'own edit\n')),
    reply('e3', 'r3'),
  ]);

  const changes = sessionChanges(model, diskFile);

  expect(changes.session.map((file) => file.path)).toEqual([side, own]);
  expect(changes.turns.map((turn) => turn.id)).toEqual(['p3']);
});

test('the rewind preview holds each file from its text at that Prompt to the file now, and the sides of a file give the old text and the new text of a diff', async () => {
  const a = path.join(work, 'a.ts');
  const b = path.join(work, 'b.ts');
  fs.writeFileSync(a, 'a2\n');
  fs.writeFileSync(b, 'b1\n');
  const model = await modelOf([
    prompt('p1', null, 'First'),
    call('c1', 'p1', 'toolu_1', 'Edit'),
    result('r1', 'c1', 'toolu_1', edit(b, 'b0\n', 'b1\n')),
    call('c2', 'r1', 'toolu_2', 'Edit'),
    result('r2', 'c2', 'toolu_2', edit(a, 'a0\n', 'a1\n')),
    reply('e1', 'r2'),
    prompt('p2', 'e1', 'Second'),
    call('c3', 'p2', 'toolu_3', 'Edit'),
    result('r3', 'c3', 'toolu_3', edit(a, 'a1\n', 'a2\n')),
    reply('e2', 'r3'),
  ]);

  const preview = rewindPreview(model, 'p2', diskFile);
  expect(preview.map((file) => [file.path, file.hunks[0]?.lines])).toEqual([[a, ['-a1', '+a2']]]);
  expect(fileSides(model, 'session', a, diskFile)).toEqual({ left: 'a0\n', right: null, disk: true });
  expect(fileSides(model, 'p2', a, diskFile)).toEqual({ left: 'a1\n', right: 'a2\n', disk: false });
  expect(fileSides(model, 'rewind:p2', a, diskFile)).toEqual({ left: 'a1\n', right: null, disk: true });
  expect(fileSides(model, 'p2', b, diskFile)).toBeNull();
});
