import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { searchKinds } from '@harness/protocol/search';
import { compareText } from '@harness/protocol/list-sort';
import { migrations } from '../migrations.ts';
import { openSideStore, type SideStore } from '../side-store.ts';
import { watchTranscripts, type TranscriptWatcher, type TranscriptWatcherOptions } from '../transcript/watcher.ts';
import { openSearchIndex, type IndexProgress, type SearchIndex, type TranscriptEvents } from './search-index.ts';

const sessionId = '5e55a0f1-0000-4000-8000-000000000f01';

type Row = [uuid: string | null, block: number, kind: string, text: string];

let root: string;
let claudeFolder: string;
let projectDir: string;
let dataDir: string;
let store: SideStore;
const running: Array<{ close(): Promise<void> }> = [];

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-search-live-'));
  claudeFolder = path.join(root, 'claude');
  projectDir = path.join(claudeFolder, 'projects', 'C--work-parser');
  dataDir = path.join(root, 'data');
  fs.mkdirSync(projectDir, { recursive: true });
  store = openSideStore(dataDir, migrations);
  logged.length = 0;
});

afterEach(async () => {
  await stop();
  store.close();
  await fs.promises.rm(root, { recursive: true, force: true });
});

async function stop(): Promise<void> {
  for (const part of running.splice(0).reverse()) await part.close();
}

function built(index: SearchIndex): Promise<void> {
  return new Promise((resolve) => {
    const unsubscribe = index.subscribe((progress) => {
      if (progress.building) return;
      unsubscribe();
      resolve();
    });
    if (!index.progress().building) resolve();
  });
}

const logged: Array<[event: string, data: Record<string, unknown> | undefined]> = [];

async function startIndex(transcripts: TranscriptEvents): Promise<SearchIndex> {
  const index = openSearchIndex({ dataDir, claudeFolder, log: (event, data) => logged.push([event, data]), transcripts, compactMs: 100 });
  running.push(index);
  await built(index);
  return index;
}

function start(options: Partial<TranscriptWatcherOptions> = {}): Promise<SearchIndex> {
  const watcher: TranscriptWatcher = watchTranscripts({ claudeFolder, db: store.db, ...options });
  running.push(watcher);
  return startIndex(watcher);
}

const noEvents: TranscriptEvents = { subscribe: () => () => {} };

const sorted = (rows: Row[]): Row[] => rows.toSorted((a, b) => compareText(JSON.stringify(a), JSON.stringify(b)));

function changeOf(index: SearchIndex, session: string): Promise<void> {
  return new Promise((resolve) => {
    const unsubscribe = index.onChange((change) => {
      if (!change.sessions.includes(session)) return;
      unsubscribe();
      resolve();
    });
  });
}

const human = { origin: { kind: 'human' }, promptSource: 'typed' };

function line(uuid: string, parentUuid: string | null, type: 'user' | 'assistant', content: unknown, extra: object = {}): string {
  const role = { role: type, ...(type === 'assistant' ? { id: `msg_${uuid}`, model: 'claude-opus-5-5', stop_reason: 'end_turn' } : {}) };
  return `${JSON.stringify({ parentUuid, isSidechain: false, type, message: { ...role, content }, uuid, timestamp: '2026-10-20T10:00:00.000Z', entrypoint: 'cli', ...extra })}\n`;
}

const prompt = (uuid: string, parentUuid: string | null, text: string): string => line(uuid, parentUuid, 'user', text, human);
const reply = (uuid: string, parentUuid: string, text: string): string => line(uuid, parentUuid, 'assistant', [{ type: 'text', text }]);

const subagentLine = (uuid: string, parentUuid: string | null, type: 'user' | 'assistant', text: string): string =>
  line(uuid, parentUuid, type, type === 'user' ? text : [{ type: 'text', text }], { isSidechain: true });

const transcript = (id = sessionId): string => path.join(projectDir, `${id}.jsonl`);
const subagent = (agentId: string, id = sessionId): string => path.join(projectDir, id, 'subagents', `agent-${agentId}.jsonl`);

function largeReplies(count: number): string {
  const text = Array.from({ length: 12_500 }, (_, i) => `word${i % 997} line${i} `).join('');
  return Array.from({ length: count }, (_, i) => reply(`l${i + 1}`, i === 0 ? 'p1' : `l${i}`, text)).join('');
}

function rowsOf(session: string): Row[] {
  const db = new DatabaseSync(path.join(dataDir, 'search-index.db'), { readOnly: true });
  try {
    return db
      .prepare('SELECT uuid, block, kind, text FROM search WHERE session = ? ORDER BY rowid')
      .all(session)
      .map((row): Row => [row.uuid as string | null, Number(row.block), String(row.kind), String(row.text)]);
  } finally {
    db.close();
  }
}

test('a new line of a large Session reaches the index in less than 1 s through the file watcher, and the index sends a live event with the Session', async () => {
  fs.writeFileSync(transcript(), prompt('p1', null, 'Why does the parser drop the last line?') + largeReplies(24));
  const index = await start();
  const changed = changeOf(index, sessionId);

  const appended = performance.now();
  fs.appendFileSync(transcript(), reply('r1', 'l24', 'The splitter drops a line with no newline.'));
  await changed;

  expect(performance.now() - appended).toBeLessThan(1000);
  expect(rowsOf(sessionId).filter(([uuid]) => uuid === 'p1' || uuid === 'r1')).toEqual([
    ['p1', 0, 'prompt', 'Why does the parser drop the last line?'],
    ['r1', 0, 'reply', 'The splitter drops a line with no newline.'],
  ]);
});

test('a new line of a Subagent file, and a new Subagent file of the Session, reach the index as the kind Subagents', async () => {
  fs.writeFileSync(transcript(), prompt('p1', null, 'Find where the parser flushes its buffer.'));
  fs.mkdirSync(path.dirname(subagent('a1')), { recursive: true });
  fs.writeFileSync(subagent('a1'), subagentLine('a1-u1', null, 'user', 'Search for the flush calls.'));
  const index = await start();

  let changed = changeOf(index, sessionId);
  fs.appendFileSync(subagent('a1'), subagentLine('a1-r1', 'a1-u1', 'assistant', 'No matches found.'));
  await changed;
  changed = changeOf(index, sessionId);
  fs.writeFileSync(subagent('a2'), subagentLine('a2-u1', null, 'user', 'Read the splitter.'));
  await changed;

  expect(rowsOf(sessionId).filter(([, , kind]) => kind === 'subagent')).toEqual([
    ['a1-u1', 0, 'subagent', 'Search for the flush calls.'],
    ['a1-r1', 0, 'subagent', 'No matches found.'],
    ['a2-u1', 0, 'subagent', 'Read the splitter.'],
  ]);
});

test('the stat pass of the watcher catches a line when Windows drops the watcher events', async () => {
  fs.writeFileSync(transcript(), prompt('p1', null, 'Sort the imports.'));
  const index = await start({ watchTree: () => ({ close() {} }), statPassMs: 100 });
  const changed = changeOf(index, sessionId);

  fs.appendFileSync(transcript(), reply('r1', 'p1', 'The imports are sorted.'));
  await changed;

  expect(rowsOf(sessionId).filter(([uuid]) => uuid === 'r1')).toEqual([['r1', 0, 'reply', 'The imports are sorted.']]);
});

test('at each start, the index reads the new lines of each transcript and Subagent file that changed while the Harness was off', async () => {
  fs.writeFileSync(transcript(), prompt('p1', null, 'Find where the parser flushes its buffer.'));
  fs.mkdirSync(path.dirname(subagent('a1')), { recursive: true });
  fs.writeFileSync(subagent('a1'), subagentLine('a1-u1', null, 'user', 'Search for the flush calls.'));
  await start();
  await stop();

  fs.appendFileSync(transcript(), reply('r1', 'p1', 'The parser never flushes.'));
  fs.appendFileSync(subagent('a1'), subagentLine('a1-r1', 'a1-u1', 'assistant', 'No matches found.'));
  fs.writeFileSync(subagent('a2'), subagentLine('a2-u1', null, 'user', 'Read the splitter.'));
  await startIndex(noEvents);

  expect(sorted(rowsOf(sessionId))).toEqual(
    sorted([
      [null, 0, 'name', 'Find where the parser flushes its buffer.'],
      ['p1', 0, 'prompt', 'Find where the parser flushes its buffer.'],
      ['r1', 0, 'reply', 'The parser never flushes.'],
      ['a1-u1', 0, 'subagent', 'Search for the flush calls.'],
      ['a1-r1', 0, 'subagent', 'No matches found.'],
      ['a2-u1', 0, 'subagent', 'Read the splitter.'],
    ]),
  );
});

test('the index reads a transcript again in full when it gets shorter', async () => {
  fs.writeFileSync(transcript(), prompt('p1', null, 'A long first Prompt about the parser.') + reply('r1', 'p1', 'A long reply about the parser.'));
  const index = await start();
  const changed = changeOf(index, sessionId);

  fs.writeFileSync(transcript(), prompt('n1', null, 'Short.'));
  await changed;

  expect(rowsOf(sessionId)).toEqual([
    [null, 0, 'name', 'Short.'],
    ['n1', 0, 'prompt', 'Short.'],
  ]);
});

function changeInPlace(file: string, from: string, to: string): void {
  const at = fs.readFileSync(file).indexOf(from);
  const fd = fs.openSync(file, 'r+');
  try {
    fs.writeSync(fd, to, at);
  } finally {
    fs.closeSync(fd);
  }
}

const parserRows = (word: string): Row[] => [
  [null, 0, 'name', `Why does the ${word} drop the last line?`],
  ['p1', 0, 'prompt', `Why does the ${word} drop the last line?`],
  ['r1', 0, 'reply', 'The splitter keeps a partial line.'],
];

test('the index reads a transcript again in full when a line before its read point changes', async () => {
  fs.writeFileSync(transcript(), prompt('p1', null, 'Why does the parser drop the last line?') + reply('r1', 'p1', 'The splitter keeps a partial line.'));
  const index = await start();
  const changed = changeOf(index, sessionId);

  changeInPlace(transcript(), 'parser', 'reader');
  fs.appendFileSync(transcript(), reply('r2', 'r1', 'The fix is in.'));
  await changed;

  expect(rowsOf(sessionId)).toEqual([...parserRows('reader'), ['r2', 0, 'reply', 'The fix is in.']]);
});

test('at the start, the index reads a transcript again in full when a line before its read point changed while the Harness was off, also with the same size', async () => {
  fs.writeFileSync(transcript(), prompt('p1', null, 'Why does the parser drop the last line?') + reply('r1', 'p1', 'The splitter keeps a partial line.'));
  await start();
  await stop();
  const size = fs.statSync(transcript()).size;

  changeInPlace(transcript(), 'parser', 'reader');
  await startIndex(noEvents);

  expect(fs.statSync(transcript()).size).toBe(size);
  expect(rowsOf(sessionId)).toEqual(parserRows('reader'));
});

const other = '5e55a0f1-0000-4000-8000-000000000f02';

const indexBytes = (): number =>
  ['', '-wal'].reduce((sum, suffix) => sum + (fs.statSync(path.join(dataDir, `search-index.db${suffix}`), { throwIfNoEntry: false })?.size ?? 0), 0);

function moveSession(id: string, to: string): void {
  fs.mkdirSync(to, { recursive: true });
  if (fs.existsSync(path.join(projectDir, id))) fs.renameSync(path.join(projectDir, id), path.join(to, id));
  fs.renameSync(path.join(projectDir, `${id}.jsonl`), path.join(to, `${id}.jsonl`));
}

test('when a transcript goes, as at a Delete, its rows leave the index, and then the index compacts in the background and its file gets smaller', async () => {
  fs.writeFileSync(transcript(), prompt('p1', null, 'Delete this Session.') + largeReplies(24));
  fs.mkdirSync(path.dirname(subagent('a1')), { recursive: true });
  fs.writeFileSync(subagent('a1'), subagentLine('a1-u1', null, 'user', 'Search for the flush calls.'));
  fs.writeFileSync(transcript(other), prompt('o1', null, 'Keep this Session.'));
  const index = await start();
  const before = indexBytes();
  const changed = changeOf(index, sessionId);

  moveSession(sessionId, path.join(root, 'bin'));

  await changed;
  await vi.waitFor(() => expect(logged.map(([event]) => event)).toContain('search-index-compacted'), { timeout: 10_000 });
  expect(rowsOf(sessionId)).toEqual([]);
  expect(rowsOf(other)).toEqual([
    [null, 0, 'name', 'Keep this Session.'],
    ['o1', 0, 'prompt', 'Keep this Session.'],
  ]);
  expect(indexBytes()).toBeLessThan(before / 4);
});

test('after a small Delete, the index does not compact, so no search waits for it', async () => {
  fs.writeFileSync(transcript(), prompt('p1', null, 'Keep this large Session.') + largeReplies(24));
  fs.writeFileSync(transcript(other), prompt('o1', null, 'Delete this small Session.'));
  const index = await start();
  const changed = changeOf(index, other);

  moveSession(other, path.join(root, 'bin'));

  await changed;
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(rowsOf(other)).toEqual([]);
  expect(logged.map(([event]) => event)).not.toContain('search-index-compacted');
});

test('a transcript that comes back, as after a restore from the Recycle Bin, comes back into the index with its Subagents through the file watcher', async () => {
  fs.writeFileSync(transcript(), prompt('p1', null, 'Restore this Session.'));
  fs.mkdirSync(path.dirname(subagent('a1')), { recursive: true });
  fs.writeFileSync(subagent('a1'), subagentLine('a1-u1', null, 'user', 'Search for the flush calls.'));
  await start();
  const bin = path.join(root, 'bin');
  moveSession(sessionId, bin);
  await vi.waitFor(() => expect(rowsOf(sessionId)).toEqual([]));

  fs.renameSync(path.join(bin, sessionId), path.join(projectDir, sessionId));
  fs.renameSync(path.join(bin, `${sessionId}.jsonl`), transcript());

  await vi.waitFor(() =>
    expect(rowsOf(sessionId)).toEqual([
      [null, 0, 'name', 'Restore this Session.'],
      ['p1', 0, 'prompt', 'Restore this Session.'],
      ['a1-u1', 0, 'subagent', 'Search for the flush calls.'],
    ]),
  );
});

test('at the start, a transcript that went while the Harness was off leaves the index, and a new one comes in', async () => {
  const third = '5e55a0f1-0000-4000-8000-000000000f03';
  fs.writeFileSync(transcript(), prompt('p1', null, 'This Session goes while off.'));
  fs.writeFileSync(transcript(other), prompt('o1', null, 'This Session stays.'));
  await start();
  await stop();

  moveSession(sessionId, path.join(root, 'bin'));
  fs.writeFileSync(transcript(third), prompt('t1', null, 'This Session comes while off.'));
  await startIndex(noEvents);

  expect(rowsOf(sessionId)).toEqual([]);
  expect(rowsOf(other)).toHaveLength(2);
  expect(rowsOf(third)).toEqual([
    [null, 0, 'name', 'This Session comes while off.'],
    ['t1', 0, 'prompt', 'This Session comes while off.'],
  ]);
  await vi.waitFor(() => expect(logged.map(([event]) => event)).toContain('search-index-compacted'));
});

test('Rebuild index deletes the index file and builds it again in the background, with the progress of the first build', async () => {
  fs.writeFileSync(transcript(), prompt('p1', null, 'Rebuild the index.'));
  fs.writeFileSync(transcript(other), prompt('o1', null, 'Rebuild all of it.'));
  const index = await start();
  const old = new DatabaseSync(path.join(dataDir, 'search-index.db'));
  old.exec("INSERT INTO search (session, uuid, block, kind, text) VALUES ('stale', NULL, 0, 'name', 'A row that only the old file has.')");
  old.close();
  const progress: IndexProgress[] = [];
  index.subscribe((item) => progress.push(item));
  const changed = changeOf(index, sessionId);

  index.rebuild();
  const atCall = index.progress();
  await built(index);
  await changed;

  expect(atCall.building).toBe(true);
  expect(progress.filter((item) => item.total > 0)).toEqual([
    { building: true, done: 0, total: 2 },
    { building: true, done: 1, total: 2 },
    { building: true, done: 2, total: 2 },
    { building: false, done: 2, total: 2 },
  ]);
  expect(rowsOf('stale')).toEqual([]);
  expect(rowsOf(sessionId)).toEqual([
    [null, 0, 'name', 'Rebuild the index.'],
    ['p1', 0, 'prompt', 'Rebuild the index.'],
  ]);
  expect(rowsOf(other)).toHaveLength(2);
});

test('a new title line changes the name rows of the Session: a title takes the place of the first Prompt', async () => {
  fs.writeFileSync(transcript(), prompt('p1', null, 'Why does the parser drop the last line?'));
  const index = await start();
  let changed = changeOf(index, sessionId);

  fs.appendFileSync(transcript(), `${JSON.stringify({ type: 'ai-title', aiTitle: 'Parser line drop', sessionId })}\n`);
  await changed;
  changed = changeOf(index, sessionId);
  fs.appendFileSync(transcript(), `${JSON.stringify({ type: 'custom-title', customTitle: 'Fix the parser', sessionId })}\n`);
  await changed;

  expect(rowsOf(sessionId).filter(([, , kind]) => kind === 'name')).toEqual([
    [null, 0, 'name', 'Fix the parser'],
    [null, 1, 'name', 'Parser line drop'],
  ]);
});

test('a line that a Session writes again with the same uuid makes no second row', async () => {
  const first = prompt('p1', null, 'Sort the imports.');
  fs.writeFileSync(transcript(), first);
  const index = await start();
  const changed = changeOf(index, sessionId);

  fs.appendFileSync(transcript(), first + reply('r1', 'p1', 'The imports are sorted.'));
  await changed;

  expect(rowsOf(sessionId)).toEqual([
    [null, 0, 'name', 'Sort the imports.'],
    ['p1', 0, 'prompt', 'Sort the imports.'],
    ['r1', 0, 'reply', 'The imports are sorted.'],
  ]);
});

test('a Session that moves to another Project stays in the index when its old transcript goes after the new one came in', async () => {
  const scope = [...searchKinds];
  fs.writeFileSync(transcript(), prompt('p1', null, 'Why does the zebrafish parser drop the last line?'));
  const index = await start();
  const moved = path.join(claudeFolder, 'projects', 'C--work-other', `${sessionId}.jsonl`);
  const added = changeOf(index, sessionId);
  fs.mkdirSync(path.dirname(moved), { recursive: true });
  fs.writeFileSync(moved, `${fs.readFileSync(transcript(), 'utf8')}${JSON.stringify({ type: 'relocated', sessionId, relocatedCwd: 'C:\\work\\other' })}\n`);
  await added;
  const gone = changeOf(index, sessionId);

  fs.rmSync(transcript());
  await gone;

  expect(await index.search({ main: 'zebrafish', name: '', scope })).toEqual([{ session: sessionId, hits: 2 }]);
  expect(rowsOf(sessionId)).toEqual([
    [null, 0, 'name', 'Why does the zebrafish parser drop the last line?'],
    ['p1', 0, 'prompt', 'Why does the zebrafish parser drop the last line?'],
  ]);
});

test('the search call finds a live line, and no longer finds the Session after its transcript goes', async () => {
  const scope = [...searchKinds];
  fs.writeFileSync(transcript(), prompt('p1', null, 'Why does the parser drop the last line?'));
  const index = await start();
  const changed = changeOf(index, sessionId);

  fs.appendFileSync(transcript(), reply('r1', 'p1', 'The splitter drops a zebrafish line.'));
  await changed;
  const found = await index.search({ main: 'zebrafish', name: '', scope });
  moveSession(sessionId, path.join(root, 'bin'));
  await vi.waitFor(async () => expect(await index.search({ main: 'zebrafish', name: '', scope })).toEqual([]));

  expect(found).toEqual([{ session: sessionId, hits: 1 }]);
});

test('a change of the index tells whether it holds a Prompt', async () => {
  fs.writeFileSync(transcript(), prompt('p1', null, 'Fix the build.'));
  const index = await start();
  const told: boolean[] = [];
  const stop = index.onChange((change) => told.push(change.prompts));
  const next = async (text: string): Promise<void> => {
    const changed = changeOf(index, sessionId);
    fs.appendFileSync(transcript(), text);
    await changed;
  };
  await next(reply('r1', 'p1', 'The build runs.'));
  await next(prompt('p2', 'r1', 'Run the tests.'));
  stop();
  expect(told).toEqual([false, true]);
});
