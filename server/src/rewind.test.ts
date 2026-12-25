import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { TranscriptEvent } from '@harness/extension-api';
import { migrations } from './migrations.ts';
import { openRewindPoints, restoredText, rewindTargets } from './rewind.ts';
import { openSideStore, type SideStore } from './side-store.ts';
import { readSession } from './transcript/reader.ts';

const sessionId = '5e55a0f1-0000-4000-8000-0000000000aa';
let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-rewind-'));
  store = openSideStore(path.join(tmp, 'data'), migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

type Line = Record<string, unknown>;
const at = (second: number): string => new Date(Date.UTC(2026, 10, 7, 12, 0, second)).toISOString();
const base = (uuid: string, parentUuid: string | null, second: number, extra: Line = {}): Line => ({ uuid, parentUuid, sessionId, isSidechain: false, timestamp: at(second), entrypoint: 'cli', cwd: 'C:\\work\\demo', ...extra });
const prompt = (uuid: string, parentUuid: string | null, second: number, text: string, extra: Line = {}): Line =>
  base(uuid, parentUuid, second, { type: 'user', message: { role: 'user', content: text }, origin: { kind: 'human' }, ...extra });
const reply = (uuid: string, parentUuid: string, second: number, block: Line, extra: Line = {}): Line =>
  base(uuid, parentUuid, second, { type: 'assistant', message: { id: `msg-${uuid}`, role: 'assistant', model: 'claude-opus-5-5', content: [block], stop_reason: block.type === 'text' ? 'end_turn' : 'tool_use' }, ...extra });
const edit = (uuid: string, parentUuid: string, second: number, callId: string, file: string, lines: string[]): Line =>
  base(uuid, parentUuid, second, {
    type: 'user',
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: callId, content: 'Done.' }] },
    toolUseResult: { filePath: file, structuredPatch: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 2, lines }] },
  });

async function modelOf(lines: Line[]) {
  const file = path.join(tmp, 'projects', 'C--work-demo', `${sessionId}.jsonl`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
  return readSession(file);
}

test('the rewind targets are the Prompts of the main line, newest first, each with the files that its turn and the later turns changed', async () => {
  const model = await modelOf([
    prompt('p1', null, 0, 'Make the plan.'),
    reply('r1', 'p1', 1, { type: 'tool_use', id: 'c1', name: 'Edit', input: { file_path: 'C:\\work\\demo\\a.ts' } }),
    edit('e1', 'r1', 2, 'c1', 'C:\\work\\demo\\a.ts', [' keep', '-old', '+new', '+more']),
    reply('r2', 'e1', 3, { type: 'text', text: 'Done.' }),
    prompt('p2', 'r2', 4, 'Now the second file.'),
    reply('r3', 'p2', 5, { type: 'tool_use', id: 'c2', name: 'Write', input: { file_path: 'C:\\work\\demo\\b.ts' } }),
    edit('e2', 'r3', 6, 'c2', 'C:\\work\\demo\\b.ts', ['+one']),
    reply('r4', 'e2', 7, { type: 'text', text: 'Done too.' }),
    prompt('p3', 'r4', 8, 'Only a question.'),
    reply('r5', 'p3', 9, { type: 'text', text: 'An answer.' }),
  ]);

  expect(rewindTargets(model)).toEqual([
    { uuid: 'p3', text: 'Only a question.', time: at(8), point: 'r4', files: [] },
    { uuid: 'p2', text: 'Now the second file.', time: at(4), point: 'r2', files: [{ path: 'C:\\work\\demo\\b.ts', added: 1, removed: 0 }] },
    {
      uuid: 'p1',
      text: 'Make the plan.',
      time: at(0),
      point: null,
      files: [
        { path: 'C:\\work\\demo\\a.ts', added: 2, removed: 1 },
        { path: 'C:\\work\\demo\\b.ts', added: 1, removed: 0 },
      ],
    },
  ]);
});

test('a Fork offers only its own Prompts, not the Prompts that it copied from its source', async () => {
  const copied = { forkedFrom: { sessionId: 'source', messageUuid: 'x' } };
  const model = await modelOf([prompt('p1', null, 0, 'Copied.', copied), reply('r1', 'p1', 1, { type: 'text', text: 'Copied reply.' }, copied), prompt('p2', 'r1', 2, 'Its own.'), reply('r2', 'p2', 3, { type: 'text', text: 'Own reply.' })]);
  expect(rewindTargets(model).map((target) => target.uuid)).toEqual(['p2']);
});

test('a restore of the code says what it did, and which files it left as they are', () => {
  expect(restoredText({ filesChanged: ['C:\\work\\demo\\src\\a.ts'] })).toBe('Restored a.ts.');
  expect(restoredText({ filesChanged: ['C:\\work\\demo\\a.ts', 'C:\\work\\demo\\b.ts'], skippedLinks: 1 })).toBe('Restored 2 files. 1 file stays as it is, because Claude Code has no safe copy of it.');
  expect(restoredText({ skippedLinks: 3 })).toBe('No file changed. 3 files stay as they are, because Claude Code has no safe copy of them.');
  expect(restoredText({ filesChanged: [] })).toBe('No file changed. Each file has its text from before this Prompt already.');
});

test('the side store keeps the rewind point over a restart until a new Prompt line comes', () => {
  let clock = Date.parse(at(10));
  const listeners = new Set<(event: TranscriptEvent) => void>();
  const open = () => openRewindPoints({ db: store.db, now: () => clock, transcripts: { subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)) } });
  let points = open();
  points.set(sessionId, 'r2');
  points.close();
  points = open();
  expect(points.get(sessionId)).toBe('r2');

  const linesEvent = (second: number) =>
    ({ type: 'lines', file: { kind: 'transcript', sessionId, path: 'x.jsonl' }, from: 0, to: 1, lines: [{ uuid: `n${second}`, parent: 'r2', type: 'user', kind: 'prompt', timestamp: at(second) }], customTitles: [], aiTitles: [], queue: [] }) as unknown as TranscriptEvent;
  for (const listener of listeners) listener(linesEvent(4));
  expect(points.get(sessionId)).toBe('r2');
  clock = Date.parse(at(11));
  for (const listener of listeners) listener(linesEvent(12));
  expect(points.get(sessionId)).toBeUndefined();
  points.close();
});
