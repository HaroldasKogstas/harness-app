import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Worker } from 'node:worker_threads';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { searchKinds } from '@harness/protocol/search';
import { compareText } from '@harness/protocol/list-sort';
import { openSearchIndex, type IndexProgress, type SearchIndex } from './search-index.ts';

const workers = vi.hoisted((): Worker[] => []);

vi.mock('node:worker_threads', async (original) => {
  const actual = await original<typeof import('node:worker_threads')>();
  class Recorded extends actual.Worker {
    constructor(...args: ConstructorParameters<typeof actual.Worker>) {
      super(...args);
      workers.push(this);
    }
  }
  return { ...actual, Worker: Recorded };
});

const fixtures = path.join(import.meta.dirname, '..', '..', '..', 'test', 'fixtures', 'transcripts', 'search');

const noEvents = { subscribe: () => () => {} };

const ids = {
  kinds: '5e55a0f1-0000-4000-8000-0000000000a1',
  skips: '5e55a0f1-0000-4000-8000-0000000000a2',
  firstPrompt: '5e55a0f1-0000-4000-8000-0000000000a3',
  commandsOnly: '5e55a0f1-0000-4000-8000-0000000000a4',
  big: '5e55a0f1-0000-4000-8000-0000000000a5',
};

type Folders = { root: string; claudeFolder: string; projectDir: string; dataDir: string };
type Row = [uuid: string | null, block: number, kind: string, text: string];

function folders(): Folders {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-search-'));
  const claudeFolder = path.join(root, 'claude');
  const projectDir = path.join(claudeFolder, 'projects', 'C--work-parser');
  fs.mkdirSync(projectDir, { recursive: true });
  return { root, claudeFolder, projectDir, dataDir: path.join(root, 'data') };
}

function place(at: Folders, name: string, sessionId: string): void {
  fs.copyFileSync(path.join(fixtures, `${name}.jsonl`), path.join(at.projectDir, `${sessionId}.jsonl`));
  const folder = path.join(fixtures, name);
  if (fs.existsSync(folder)) fs.cpSync(folder, path.join(at.projectDir, sessionId), { recursive: true });
}

function writeTranscript(at: Folders, sessionId: string, lines: object[]): void {
  fs.writeFileSync(path.join(at.projectDir, `${sessionId}.jsonl`), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
}

function message(uuid: string, parentUuid: string | null, type: 'user' | 'assistant', content: unknown, extra: object = {}): object {
  const role = { role: type, ...(type === 'assistant' ? { id: `msg_${uuid}`, model: 'claude-opus-5-5', stop_reason: 'end_turn' } : {}) };
  return { parentUuid, isSidechain: false, type, message: { ...role, content }, uuid, timestamp: '2026-10-20T10:00:00.000Z', entrypoint: 'cli', ...extra };
}

const human = { origin: { kind: 'human' }, promptSource: 'typed' };

function snapshot(folder: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const entry of fs.readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    const stat = fs.statSync(file);
    files[path.relative(folder, file)] = `${stat.size} ${stat.mtimeMs}`;
  }
  return files;
}

function built(index: SearchIndex): Promise<IndexProgress> {
  return new Promise((resolve) => {
    const unsubscribe = index.subscribe((progress) => {
      if (progress.building) return;
      unsubscribe();
      resolve(progress);
    });
    if (!index.progress().building) resolve(index.progress());
  });
}

function writeSmall(at: Folders, sessionId: string, text: string, mtime: Date): void {
  writeTranscript(at, sessionId, [message('s1', null, 'user', text, human), message('s2', 's1', 'assistant', [{ type: 'text', text: `${text} Done.` }])]);
  fs.utimesSync(path.join(at.projectDir, `${sessionId}.jsonl`), mtime, mtime);
}

function writeLarge(at: Folders, sessionId: string, mtime: Date): void {
  const text = Array.from({ length: 12_500 }, (_, i) => `word${i % 997} line${i} `).join('');
  const replies = Array.from({ length: 24 }, (_, i) => message(`l${i + 1}`, i === 0 ? 'l0' : `l${i}`, 'assistant', [{ type: 'text', text }]));
  writeTranscript(at, sessionId, [message('l0', null, 'user', 'Index this large Session.', human), ...replies]);
  fs.utimesSync(path.join(at.projectDir, `${sessionId}.jsonl`), mtime, mtime);
}

function rowsOf(dataDir: string, sessionId: string): Row[] {
  const db = new DatabaseSync(path.join(dataDir, 'search-index.db'), { readOnly: true });
  try {
    return db
      .prepare('SELECT uuid, block, kind, text FROM search WHERE session = ? ORDER BY rowid')
      .all(sessionId)
      .map((row): Row => [row.uuid as string | null, Number(row.block), String(row.kind), String(row.text)]);
  } finally {
    db.close();
  }
}

describe('the first build of Sessions of each kind', () => {
  let at: Folders;
  let index: SearchIndex;
  let atOpen: IndexProgress;
  let before: Record<string, string>;
  const progress: IndexProgress[] = [];

  beforeAll(async () => {
    at = folders();
    place(at, 'kinds', ids.kinds);
    place(at, 'skips', ids.skips);
    place(at, 'first-prompt', ids.firstPrompt);
    place(at, 'commands-only', ids.commandsOnly);
    writeTranscript(at, ids.big, [
      message('b1', null, 'user', 'Paste the log.', human),
      message('b2', 'b1', 'assistant', [{ type: 'text', text: 'L'.repeat(250_000) }]),
      message('b3', 'b2', 'assistant', [{ type: 'tool_use', id: 'toolu_b3', name: 'Bash', input: { command: 'type build.log' } }]),
      message('b4', 'b3', 'user', [{ type: 'tool_result', tool_use_id: 'toolu_b3', content: `${'H'.repeat(1500)}${'M'.repeat(3000)}${'T'.repeat(500)}` }]),
    ]);
    const records = path.join(at.root, 'local', 'Claude-Data', 'claude_test', 'claude-code-sessions', 'account', 'org');
    fs.mkdirSync(records, { recursive: true });
    fs.writeFileSync(path.join(records, 'local_1.json'), JSON.stringify({ cliSessionId: ids.kinds, title: 'Name from the app', titleSource: 'user' }));
    before = snapshot(at.claudeFolder);
    const localAppData = process.env.LOCALAPPDATA;
    process.env.LOCALAPPDATA = path.join(at.root, 'local');
    index = openSearchIndex({ dataDir: at.dataDir, claudeFolder: at.claudeFolder, log: () => {}, transcripts: noEvents });
    process.env.LOCALAPPDATA = localAppData;
    atOpen = index.progress();
    index.subscribe((item) => progress.push(item));
    await built(index);
  });

  afterAll(async () => {
    await index.close();
    fs.rmSync(at.root, { recursive: true, force: true });
  });

  test('builds search-index.db in the data folder in the background, reports its progress, and changes no file in the Claude folder', () => {
    expect(atOpen.building).toBe(true);
    expect(fs.existsSync(path.join(at.dataDir, 'search-index.db'))).toBe(true);
    expect(progress[0]).toMatchObject({ building: true, total: 5 });
    expect(progress.map((item) => item.done)).toEqual(progress.map((item) => item.done).toSorted((a, b) => a - b));
    expect(progress.at(-1)).toEqual({ building: false, done: 5, total: 5 });
    expect(snapshot(at.claudeFolder)).toEqual(before);
  });

  test('a finished build empties the WAL file of the index', () => {
    expect(fs.statSync(path.join(at.dataDir, 'search-index.db-wal')).size).toBe(0);
    const db = new DatabaseSync(path.join(at.dataDir, 'search-index.db'), { readOnly: true });
    try {
      expect(db.prepare('SELECT count(*) AS n FROM search').get()?.n).toBeGreaterThan(0);
    } finally {
      db.close();
    }
  });

  test('the index is one FTS5 table: a term matches any part of a word in any case, snippet() works, and the Session, uuid, block, and kind are not indexed', () => {
    const db = new DatabaseSync(path.join(at.dataDir, 'search-index.db'), { readOnly: true });
    try {
      const hits = (term: string): unknown[] => db.prepare('SELECT session, uuid FROM search WHERE search MATCH ?').all(`"${term}"`).map((row) => [row.session, row.uuid]);
      const snippet = db.prepare("SELECT snippet(search, -1, '[', ']', '…', 64) AS text FROM search WHERE search MATCH ?");

      expect(db.prepare("SELECT name FROM sqlite_master WHERE sql LIKE 'CREATE VIRTUAL TABLE%'").all().map((row) => row.name)).toEqual(['search']);
      expect(hits('ARSER DRO')).toEqual([[ids.kinds, 'p1']]);
      expect(snippet.get('"last line"')?.text).toBe('Why does the parser drop the [last line]?');
      expect(hits(ids.kinds)).toEqual([]);
      expect(hits('cmd1')).toEqual([]);
      expect(hits('prompt')).toEqual([]);
    } finally {
      db.close();
    }
  });

  test('My messages: one row for each text block of your Prompts, and a slash command with arguments counts as /name args', () => {
    const prompts = (sessionId: string): Row[] => rowsOf(at.dataDir, sessionId).filter(([, , kind]) => kind === 'prompt');

    expect(prompts(ids.kinds)).toEqual([
      ['cmd1', 0, 'prompt', '/effort high'],
      ['p1', 1, 'prompt', 'Why does the parser drop the last line?'],
    ]);
    expect(prompts(ids.commandsOnly)).toEqual([['cmd2', 0, 'prompt', '/effort max']]);
  });

  test('the worker gives the Prompt texts of the Prompts page, of all Sessions or of some Sessions', async () => {
    const all = await index.prompts(null);
    expect(all?.filter((row) => row.session === ids.kinds)).toEqual([
      { session: ids.kinds, uuid: 'cmd1', text: '/effort high' },
      { session: ids.kinds, uuid: 'p1', text: 'Why does the parser drop the last line?' },
    ]);
    expect(await index.prompts([ids.commandsOnly])).toEqual([{ session: ids.commandsOnly, uuid: 'cmd2', text: '/effort max' }]);
  });

  test('Claude replies and Thinking: one row for each text block of a reply, and one for each thinking block that has text', () => {
    const rows = rowsOf(at.dataDir, ids.kinds).filter(([, , kind]) => kind === 'reply' || kind === 'thinking');

    expect(rows).toEqual([
      ['r1', 0, 'thinking', 'The splitter keeps a partial line.'],
      ['r1', 2, 'reply', 'I will read the splitter.'],
      ['r5', 0, 'reply', 'The splitter drops a line with no newline.'],
    ]);
  });

  test('Tool calls: one row for each tool call with the values of its key inputs, and no row for a call with none of them', () => {
    const rows = rowsOf(at.dataDir, ids.kinds).filter(([, , kind]) => kind === 'tool-call');

    expect(rows).toEqual([
      ['r1', 3, 'tool-call', 'C:\\work\\parser\\split.ts'],
      ['r2', 0, 'tool-call', 'npm test\nRun the tests'],
      ['r4', 0, 'tool-call', 'Find the flush\nFind where the parser flushes its buffer.'],
    ]);
  });

  test('Tool output: one row for each tool result with its text and no image, and a result of more than 2,000 characters keeps its first 1,500 and its last 500 characters', () => {
    const outputs = (sessionId: string): Row[] => rowsOf(at.dataDir, sessionId).filter(([, , kind]) => kind === 'tool-output');

    expect(outputs(ids.kinds)).toEqual([
      ['tr1', 0, 'tool-output', "export function split(text) {\n  return text.split('\\n').slice(0, -1);\n}"],
      ['tr2', 0, 'tool-output', '3 tests passed.'],
      ['tr3', 0, 'tool-output', 'Todos have been modified.'],
      ['tr4', 0, 'tool-output', 'The parser never flushes.'],
    ]);
    expect(outputs(ids.big)).toEqual([['b4', 0, 'tool-output', `${'H'.repeat(1500)}\n${'T'.repeat(500)}`]]);
  });

  test('Names: one row for each distinct title, else the first Prompt, else the first command, and never a name from the Claude app', () => {
    const names = (sessionId: string): unknown[] =>
      rowsOf(at.dataDir, sessionId)
        .filter(([, , kind]) => kind === 'name')
        .map(([uuid, , , text]) => [uuid, text])
        .toSorted((a, b) => compareText(String(a[1]), String(b[1])));

    expect(names(ids.kinds)).toEqual([
      [null, 'Fix the parser'],
      [null, 'Line splitter'],
      [null, 'Parser work'],
    ]);
    expect(names(ids.skips)).toEqual([[null, 'Plan the export.']]);
    expect(names(ids.firstPrompt)).toEqual([[null, 'Sort the imports.']]);
    expect(names(ids.commandsOnly)).toEqual([[null, '/model']]);
  });

  test('skips each marker of the Skipped table, and the tool output files in tool-results', () => {
    expect(rowsOf(at.dataDir, ids.skips)).toEqual([
      [null, 0, 'name', 'Plan the export.'],
      ['p1', 1, 'prompt', 'Plan the export.'],
      ['r1', 0, 'reply', 'Here is the plan.'],
      ['r2', 0, 'reply', 'The task finished.'],
      ['p2', 0, 'prompt', 'Export to Markdown.'],
      ['r3', 0, 'reply', 'The Markdown export is done.'],
      ['p3', 0, 'prompt', 'Export to HTML.'],
      ['p4', 0, 'prompt', 'Continue.'],
      ['r4', 0, 'reply', 'The HTML export is done.'],
    ]);
    expect(rowsOf(at.dataDir, ids.kinds).map(([, , , text]) => text)).not.toContain('Text only in the side file.');
  });

  test('holds the messages of side paths, and a uuid that repeats in one file makes no second row', () => {
    const rows = rowsOf(at.dataDir, ids.skips);

    expect(rows.filter(([uuid]) => uuid === 'p2' || uuid === 'r3')).toEqual([
      ['p2', 0, 'prompt', 'Export to Markdown.'],
      ['r3', 0, 'reply', 'The Markdown export is done.'],
    ]);
    expect(rows.filter(([uuid]) => uuid === 'p3')).toEqual([['p3', 0, 'prompt', 'Export to HTML.']]);
  });

  test('a block of more than 100,000 characters splits into rows of at most 100,000 characters', () => {
    const parts = rowsOf(at.dataDir, ids.big).filter(([uuid]) => uuid === 'b2');

    expect(parts.map(([uuid, block, kind, text]) => [uuid, block, kind, text.length])).toEqual([
      ['b2', 0, 'reply', 100_000],
      ['b2', 0, 'reply', 100_000],
      ['b2', 0, 'reply', 50_000],
    ]);
    expect(parts.map(([, , , text]) => text).join('')).toBe('L'.repeat(250_000));
  });

  test('Subagents: the prompt, replies, thinking, tool calls, and tool output of each Subagent transcript, as the kind Subagents', () => {
    expect(rowsOf(at.dataDir, ids.kinds).filter(([, , kind]) => kind === 'subagent')).toEqual([
      ['k1-u1', 0, 'subagent', 'Find where the parser flushes its buffer.'],
      ['k1-r1', 0, 'subagent', 'Search for the flush calls.'],
      ['k1-r1', 1, 'subagent', 'C:\\work\\parser\nflush\\('],
      ['k1-tr1', 0, 'subagent', 'No matches found'],
      ['k1-r2', 0, 'subagent', 'The parser never flushes.'],
    ]);
  });
});

describe('a build in parts', () => {
  const oldest = '5e55a0f1-0000-4000-8000-0000000000b1';
  const large = '5e55a0f1-0000-4000-8000-0000000000b2';
  const newest = '5e55a0f1-0000-4000-8000-0000000000b3';
  let at: Folders;
  let index: SearchIndex | undefined;

  beforeAll(() => {
    at = folders();
    const now = Date.now();
    writeSmall(at, oldest, 'The oldest Session.', new Date(now - 2 * 3600_000));
    writeLarge(at, large, new Date(now - 3600_000));
    writeSmall(at, newest, 'The newest Session.', new Date(now));
  });

  afterAll(async () => {
    await index?.close();
    fs.rmSync(at.root, { recursive: true, force: true });
  });

  test('commits the rows of each Session on their own, newest Session first, so search can use the built part', async () => {
    index = openSearchIndex({ dataDir: at.dataDir, claudeFolder: at.claudeFolder, log: () => {}, transcripts: noEvents });
    const opened = index;
    const part = await new Promise<number[]>((resolve) => {
      const unsubscribe = opened.subscribe((progress) => {
        if (progress.done !== 1) return;
        unsubscribe();
        resolve([newest, large, oldest].map((sessionId) => rowsOf(at.dataDir, sessionId).length));
      });
    });

    expect([part[0], part[2]]).toEqual([3, 0]);
  });

  test('a build that stops goes on at the next start, with no second row of a built Session', async () => {
    await index?.close();
    index = openSearchIndex({ dataDir: at.dataDir, claudeFolder: at.claudeFolder, log: () => {}, transcripts: noEvents });
    const progress: IndexProgress[] = [];
    index.subscribe((item) => progress.push(item));
    await built(index);

    expect(progress[0]).toMatchObject({ building: true, total: 3 });
    expect(progress[0]?.done).toBeGreaterThanOrEqual(1);
    expect(progress.at(-1)).toEqual({ building: false, done: 3, total: 3 });
    expect(rowsOf(at.dataDir, newest)).toEqual([
      [null, 0, 'name', 'The newest Session.'],
      ['s1', 0, 'prompt', 'The newest Session.'],
      ['s2', 0, 'reply', 'The newest Session. Done.'],
    ]);
    expect(rowsOf(at.dataDir, large).filter(([uuid]) => uuid === 'l0')).toEqual([['l0', 0, 'prompt', 'Index this large Session.']]);
    expect(rowsOf(at.dataDir, oldest)).toHaveLength(3);
  });
});

test('the build runs in a worker thread, so the event loop of the engine server stays free', async () => {
  const at = folders();
  writeLarge(at, '5e55a0f1-0000-4000-8000-0000000000c1', new Date());
  let longestGap = 0;
  let last = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    longestGap = Math.max(longestGap, now - last);
    last = now;
  }, 5);
  const started = performance.now();
  const index = openSearchIndex({ dataDir: at.dataDir, claudeFolder: at.claudeFolder, log: () => {}, transcripts: noEvents });
  let buildMs = 0;
  try {
    await built(index);
    buildMs = performance.now() - started;
  } finally {
    clearInterval(timer);
    await index.close();
    fs.rmSync(at.root, { recursive: true, force: true });
  }

  expect(longestGap).toBeLessThan(Math.max(100, buildMs / 2));
});

test('a made name is a name row next to the first Prompt: the Name box finds the Session by it, also after a Rebuild', async () => {
  const at = folders();
  const sessionId = '5e55a0f1-0000-4000-8000-0000000000f2';
  writeSmall(at, sessionId, 'go', new Date());
  const madeNames: Record<string, string> = {};
  const index = openSearchIndex({ dataDir: at.dataDir, claudeFolder: at.claudeFolder, log: () => {}, transcripts: noEvents, madeNames: () => madeNames });
  const byName = { main: '', name: 'lighthouse', scope: [...searchKinds] };
  try {
    await built(index);
    expect(await index.search(byName)).toEqual([]);

    madeNames[sessionId] = 'Prepare lighthouse-beam branch for merge';
    index.madeName(sessionId, madeNames[sessionId]);
    await vi.waitFor(async () => expect((await index.search(byName)).map((match) => match.session)).toEqual([sessionId]));
    expect(rowsOf(at.dataDir, sessionId).filter((row) => row[2] === 'name').map((row) => row[3])).toEqual(['Prepare lighthouse-beam branch for merge', 'go']);

    index.rebuild();
    await vi.waitFor(() => expect(index.progress().building).toBe(false));
    expect((await index.search(byName)).map((match) => match.session)).toEqual([sessionId]);
  } finally {
    await index.close();
    fs.rmSync(at.root, { recursive: true, force: true });
  }
});

test('a search worker that stops is started again, and the search answers again', async () => {
  const at = folders();
  const sessionId = '5e55a0f1-0000-4000-8000-0000000000f1';
  writeSmall(at, sessionId, 'Find the restart word.', new Date());
  const logged: unknown[] = [];
  const index = openSearchIndex({ dataDir: at.dataDir, claudeFolder: at.claudeFolder, log: (event, data) => logged.push([event, data]), transcripts: noEvents, restartMs: 10 });
  try {
    await built(index);
    const query = { main: 'restart', name: '', scope: [...searchKinds] };
    expect((await index.search(query)).map((match) => match.session)).toEqual([sessionId]);
    await workers.at(-1)?.terminate();
    expect(await index.search(query)).toEqual([]);
    expect(index.progress().down).toBe(true);

    await vi.waitFor(async () => expect((await index.search(query)).map((match) => match.session)).toEqual([sessionId]), { timeout: 10_000 });
    await vi.waitFor(() => expect(index.progress()).toEqual({ building: false, done: 1, total: 1 }));
    expect(logged).toEqual([['search-worker-exited', { code: 1 }]]);
  } finally {
    await index.close();
    fs.rmSync(at.root, { recursive: true, force: true });
  }
});

test('a Rebuild while another process holds an index file that does not open shows the worker as down, and search works again once the file is free', async () => {
  const at = folders();
  const sessionId = '5e55a0f1-0000-4000-8000-0000000000f2';
  writeSmall(at, sessionId, 'Find the locked word.', new Date());
  const logged: string[] = [];
  const index = openSearchIndex({ dataDir: at.dataDir, claudeFolder: at.claudeFolder, log: (event) => logged.push(event), transcripts: noEvents, restartMs: 50 });
  let holder: DatabaseSync | undefined;
  try {
    await built(index);
    holder = new DatabaseSync(path.join(at.dataDir, 'search-index.db'));
    const query = { main: 'locked', name: '', scope: [...searchKinds] };
    holder.exec('PRAGMA user_version = 1');

    index.rebuild();

    await vi.waitFor(() => expect(index.progress().down).toBe(true), { timeout: 10_000 });
    expect(await index.search(query)).toEqual([]);
    holder.close();
    await vi.waitFor(async () => expect((await index.search(query)).map((match) => match.session)).toEqual([sessionId]), { timeout: 15_000 });
    await vi.waitFor(() => expect(index.progress()).toEqual({ building: false, done: 1, total: 1 }));
    expect(logged).toContain('search-worker-exited');
  } finally {
    if (holder?.isOpen === true) holder.close();
    await index.close();
    fs.rmSync(at.root, { recursive: true, force: true });
  }
});

test('a transcript that goes away during the build is skipped and logged, and the build goes on', async () => {
  const at = folders();
  const gone = '5e55a0f1-0000-4000-8000-0000000000e1';
  const last = '5e55a0f1-0000-4000-8000-0000000000e3';
  const now = Date.now();
  writeSmall(at, gone, 'This Session goes away.', new Date(now - 2 * 3600_000));
  writeSmall(at, last, 'This Session stays.', new Date(now - 3 * 3600_000));
  writeLarge(at, '5e55a0f1-0000-4000-8000-0000000000e2', new Date(now));
  const logged: unknown[] = [];
  const index = openSearchIndex({ dataDir: at.dataDir, claudeFolder: at.claudeFolder, log: (event, data) => logged.push([event, data]), transcripts: noEvents });
  const unsubscribe = index.subscribe((progress) => {
    if (progress.done === 0) fs.rmSync(path.join(at.projectDir, `${gone}.jsonl`));
  });
  try {
    expect(await built(index)).toEqual({ building: false, done: 3, total: 3 });
    expect(rowsOf(at.dataDir, gone)).toEqual([]);
    expect(rowsOf(at.dataDir, last)).toHaveLength(3);
    expect(logged).toEqual([['search-index-skipped', expect.objectContaining({ file: path.join(at.projectDir, `${gone}.jsonl`) })]]);
  } finally {
    unsubscribe();
    await index.close();
    fs.rmSync(at.root, { recursive: true, force: true });
  }
});

test('an index file with damaged pages behind a good header: the build makes a new index', async () => {
  const at = folders();
  const sessionId = '5e55a0f1-0000-4000-8000-0000000000d2';
  writeSmall(at, sessionId, 'Read past the header.', new Date());
  const first = openSearchIndex({ dataDir: at.dataDir, claudeFolder: at.claudeFolder, log: () => {}, transcripts: noEvents });
  await built(first);
  await first.close();
  const file = path.join(at.dataDir, 'search-index.db');
  const bytes = fs.readFileSync(file);
  bytes.fill(0, 8192);
  fs.writeFileSync(file, bytes);
  const index = openSearchIndex({ dataDir: at.dataDir, claudeFolder: at.claudeFolder, log: () => {}, transcripts: noEvents });
  try {
    expect(await built(index)).toEqual({ building: false, done: 1, total: 1 });
    expect(rowsOf(at.dataDir, sessionId)).toHaveLength(3);
  } finally {
    await index.close();
    fs.rmSync(at.root, { recursive: true, force: true });
  }
});

test.each<[string, (file: string) => void]>([
  ['damaged bytes', (file) => fs.writeFileSync(file, 'This is not an index file. '.repeat(400))],
  [
    'another format',
    (file) => {
      const db = new DatabaseSync(file);
      db.exec("CREATE VIRTUAL TABLE search USING fts5(session UNINDEXED, text, tokenize = 'trigram'); PRAGMA user_version = 99");
      db.exec("INSERT INTO search (session, text) VALUES ('5e55a0f1-0000-4000-8000-0000000000d1', 'A row of the old format.')");
      db.close();
    },
  ],
])('an index file with %s: the build makes a new index', async (_name, damage) => {
  const at = folders();
  const sessionId = '5e55a0f1-0000-4000-8000-0000000000d1';
  writeSmall(at, sessionId, 'Rebuild the index.', new Date());
  fs.mkdirSync(at.dataDir, { recursive: true });
  damage(path.join(at.dataDir, 'search-index.db'));
  const index = openSearchIndex({ dataDir: at.dataDir, claudeFolder: at.claudeFolder, log: () => {}, transcripts: noEvents });
  try {
    expect(await built(index)).toEqual({ building: false, done: 1, total: 1 });
    expect(rowsOf(at.dataDir, sessionId)).toEqual([
      [null, 0, 'name', 'Rebuild the index.'],
      ['s1', 0, 'prompt', 'Rebuild the index.'],
      ['s2', 0, 'reply', 'Rebuild the index. Done.'],
    ]);
  } finally {
    await index.close();
    fs.rmSync(at.root, { recursive: true, force: true });
  }
});
