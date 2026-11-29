import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { ListedSession } from '@harness/protocol/sessions';
import { createDeletes, type Deletes } from './deletes.ts';
import { forkLinkReader } from './fork.ts';
import { migrations } from './migrations.ts';
import { openSideStore, sessionTables, type SideStore } from './side-store.ts';

const repo = path.join(import.meta.dirname, '..', '..');
const source = '5e55a0f1-0000-4000-8000-00000000de01';
const fork = '5e55a0f1-0000-4000-8000-00000000de02';
const older = '5e55a0f1-0000-4000-8000-00000000de03';

let tmp: string;
let claude: string;
let temp: string;
let bin: string;
let project: string;
let store: SideStore;
let clock: number;
let refusals: Record<string, string>;
let stopped: string[];
let deletes: Deletes;

const listed = (sessionId: string, fields: Partial<ListedSession> = {}): ListedSession => ({
  sessionId,
  file: path.join(project, `${sessionId}.jsonl`),
  name: sessionId.slice(-4),
  project: { path: 'C:\\work\\demo', name: 'demo', folderGone: false },
  folder: 'C:\\work\\demo',
  worktree: null,
  origin: 'cli',
  device: null,
  created: null,
  lastActivity: null,
  length: 2,
  link: null,
  ...fields,
});

function write(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

let sessions: ListedSession[];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-deletes-'));
  claude = path.join(tmp, 'claude');
  temp = path.join(tmp, 'temp');
  bin = path.join(tmp, 'bin');
  project = path.join(claude, 'projects', 'C--work-demo');
  store = openSideStore(path.join(tmp, 'data'), migrations);
  clock = Date.UTC(2026, 10, 8, 12);
  refusals = {};
  stopped = [];
  write(path.join(project, `${source}.jsonl`), 'x'.repeat(100));
  write(path.join(project, `${older}.jsonl`), 'o'.repeat(40));
  write(path.join(project, source, 'subagents', 'agent-a1.jsonl'), 'a'.repeat(30));
  write(path.join(project, source, 'tool-results', 'call-1.txt'), 't'.repeat(20));
  write(path.join(claude, 'file-history', source, 'f1@v1'), 'h'.repeat(10));
  write(path.join(claude, 'session-env', source, 'env.sh'), 'e'.repeat(5));
  write(path.join(claude, 'debug', `${source}.txt`), 'd'.repeat(5));
  write(path.join(temp, 'claude', '0bf3f4843a93f859', source, 'paste-1.png'), 'p'.repeat(15));
  write(path.join(claude, 'history.jsonl'), 'never');
  write(path.join(project, `${fork}.jsonl`), 'f'.repeat(50));
  sessions = [listed(source), listed(fork, { link: { kind: 'fork', source, forkPoint: null } })];
  deletes = createDeletes({
    db: store.db,
    claudeFolder: claude,
    temp,
    dataDir: path.join(tmp, 'data'),
    helper: { command: process.execPath, args: [recorder(), bin] },
    copiedPart: async () => related(),
    sessions: {
      get: (sessionId) => sessions.find((item) => item.sessionId === sessionId),
      list: () => sessions,
      olderFiles: (sessionId) => (sessionId === source ? [path.join(project, `${older}.jsonl`)] : []),
      forks: (sessionId) => sessions.filter((item) => item.link?.kind === 'fork' && item.link.source === sessionId).map((item) => item.sessionId),
      relist: () => {},
    },
    refusal: (sessionId) => refusals[sessionId] ?? null,
    stopEngine: async (sessionId) => void stopped.push(sessionId),
    now: () => clock,
  });
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

const related = () => [
  { from: path.join(project, source, 'subagents', 'agent-a1.jsonl'), name: 'subagents/agent-a1.jsonl' },
  { from: path.join(project, source, 'tool-results', 'call-1.txt'), name: 'tool-results/call-1.txt' },
];

function recorder(): string {
  const script = path.join(tmp, 'recording-bin.mjs');
  fs.writeFileSync(
    script,
    `import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
const input = fs.readFileSync(0, 'utf8');
fs.appendFileSync(${JSON.stringify(path.join(tmp, 'moves.log'))}, input);
const child = spawnSync(process.execPath, [${JSON.stringify(path.join(repo, 'tools', 'fake-recycle-bin.ts'))}, ...process.argv.slice(2)], { input, encoding: 'utf8', windowsHide: true });
process.stdout.write(child.stdout);
process.exit(child.status ?? 1);
`,
  );
  return script;
}

const moves = (): string[] => fs.readFileSync(path.join(tmp, 'moves.log'), 'utf8').split(/\r?\n/).filter((line) => line !== '').map((line) => path.basename(line));

const binned = (): string[] => (fs.existsSync(bin) ? fs.readdirSync(bin).map((name) => name.replace(/^[0-9a-f-]{37}/, '')).sort() : []);

test('the Session files are the transcript, its Session folder, its parts in the Claude folder and in TEMP, and the older transcripts of its app rewinds, with their size', async () => {
  const files = await deletes.files(source);
  expect(files.files.map((file) => path.relative(tmp, file.path)).sort()).toEqual(
    [
      path.join('claude', 'debug', `${source}.txt`),
      path.join('claude', 'file-history', source),
      path.join('claude', 'projects', 'C--work-demo', older + '.jsonl'),
      path.join('claude', 'projects', 'C--work-demo', source),
      path.join('claude', 'projects', 'C--work-demo', source + '.jsonl'),
      path.join('claude', 'session-env', source),
      path.join('temp', 'claude', '0bf3f4843a93f859', source),
    ].sort(),
  );
  expect(files.size).toBe(100 + 40 + 30 + 20 + 10 + 5 + 5 + 15);
});

test('the plan gives the count, the size, the list, and the warnings: an app Session, a Session with Forks, and a refused Session with its reason', async () => {
  sessions.push(listed('5e55a0f1-0000-4000-8000-00000000de09', { origin: 'app' }));
  write(path.join(project, '5e55a0f1-0000-4000-8000-00000000de09.jsonl'), 'z');
  refusals[fork] = 'A turn runs';
  const plan = await deletes.plan([source, fork, '5e55a0f1-0000-4000-8000-00000000de09']);
  expect(plan.sessions.map((item) => [item.sessionId, item.refused, item.warnings])).toEqual([
    [source, null, ['Its Forks keep their copied files: the Delete copies them into each Fork first.']],
    [fork, 'A turn runs', []],
    ['5e55a0f1-0000-4000-8000-00000000de09', null, ['The Claude app still lists it.']],
  ]);
  expect([plan.count, plan.size]).toEqual([2, 225 + 1]);
});

test('the Delete copies the files of the source into each Fork first, stops an idle Engine, moves the side files, then the transcript last, and keeps the Never deleted files', async () => {
  const result = await deletes.run([source]);
  expect(result).toEqual({ moved: [source], kept: [], size: 225 });
  expect(fs.readFileSync(path.join(project, fork, 'subagents', 'agent-a1.jsonl'), 'utf8')).toBe('a'.repeat(30));
  expect(fs.existsSync(path.join(project, fork, 'tool-results', 'call-1.txt'))).toBe(true);
  expect(stopped).toEqual([source]);
  expect(fs.existsSync(path.join(project, `${source}.jsonl`))).toBe(false);
  expect(moves().slice(-2)).toEqual([`${source}.jsonl`, `${older}.jsonl`]);
  expect(moves().slice(0, -2).sort()).toEqual([`${source}`, `${source}`, `${source}`, `${source}`, `${source}.txt`].sort());
  expect(fs.existsSync(path.join(claude, 'history.jsonl'))).toBe(true);
  expect(fs.existsSync(path.join(project, `${fork}.jsonl`))).toBe(true);
});

test('the Delete checks each Session again at the moment of the Delete, and a refused Session keeps all its files', async () => {
  refusals[source] = 'Another program has this Session open';
  expect(await deletes.run([source])).toEqual({ moved: [], kept: [{ sessionId: source, reason: 'Another program has this Session open' }], size: 0 });
  expect(binned()).toEqual([]);
  expect(stopped).toEqual([]);
});

test('when the helper stops an item, the Delete keeps the transcript and tells why', async () => {
  deletes = createDeletes({
    db: store.db,
    claudeFolder: claude,
    temp,
    helper: { command: process.execPath, args: [path.join(repo, 'tools', 'fake-recycle-bin.ts'), bin, path.join(claude, 'file-history')] },
    sessions: { get: (sessionId) => sessions.find((item) => item.sessionId === sessionId), list: () => sessions, olderFiles: () => [], forks: () => [], relist: () => {} },
    refusal: () => null,
    copiedPart: async () => [],
    stopEngine: async () => {},
    now: () => clock,
  });
  const result = await deletes.run([source]);
  expect(result.moved).toEqual([]);
  const binnedPaths = [path.join(project, source), path.join(claude, 'session-env', source), path.join(claude, 'debug', `${source}.txt`), path.join(temp, 'claude', '0bf3f4843a93f859', source)];
  expect(result.kept).toEqual([{ sessionId: source, reason: `The Recycle Bin did not take every file, so the transcript stays. Restore these from the Recycle Bin: ${binnedPaths.join(', ')}. Nothing was deleted for good.` }]);
  expect(fs.existsSync(path.join(project, `${source}.jsonl`))).toBe(true);
});

function withHelper(code: string): Deletes {
  const script = path.join(tmp, 'helper.cjs');
  fs.writeFileSync(script, code);
  return createDeletes({
    db: store.db,
    claudeFolder: claude,
    temp,
    helper: { command: process.execPath, args: [script, bin] },
    sessions: { get: (sessionId) => sessions.find((item) => item.sessionId === sessionId), list: () => sessions, olderFiles: () => [], forks: () => [], relist: () => {} },
    refusal: () => null,
    copiedPart: async () => [],
    stopEngine: async () => {},
    now: () => clock,
  });
}

const helperHead = `const fs = require('fs'); const path = require('path'); const bin = process.argv[2]; fs.mkdirSync(bin, { recursive: true });
const paths = fs.readFileSync(0, 'utf8').split('\\n').filter(Boolean);
const recycle = (file) => fs.renameSync(file, path.join(bin, String(Math.random()).slice(2) + path.basename(file)));
`;

test('a side file that the shell deletes with no Recycle Bin item is named as deleted for good, and the moved ones are named for a restore', async () => {
  deletes = withHelper(`${helperHead}for (const file of paths) {
  if (file.includes('debug')) { fs.rmSync(file); process.stdout.write(JSON.stringify({ path: file, result: 'gone' }) + '\\n'); }
  else { recycle(file); process.stdout.write(JSON.stringify({ path: file, result: 'recycled' }) + '\\n'); }
}`);
  const result = await deletes.run([source]);
  expect(result.moved).toEqual([]);
  const reason = result.kept[0]?.reason ?? '';
  expect(reason).toContain(`Restore these from the Recycle Bin: ${path.join(project, source)}, `);
  expect(reason).toContain(`These are deleted for good, because the Recycle Bin did not keep them: ${path.join(claude, 'debug', `${source}.txt`)}.`);
  expect(reason).not.toContain('Nothing was deleted for good');
  expect(fs.existsSync(path.join(project, `${source}.jsonl`))).toBe(true);
});

test('a helper that ends with an error after it moved some files names the files that left their place', async () => {
  deletes = withHelper(`${helperHead}recycle(paths[0]); process.stderr.write('made-up crash'); process.exit(1);`);
  const result = await deletes.run([source]);
  expect(result.kept[0]?.reason).toBe(
    `The Recycle Bin did not take every file, so the transcript stays. The Recycle Bin helper stopped: The Recycle Bin helper ended with code 1: made-up crash. These left their place, so look for them in the Recycle Bin: ${path.join(project, source)}.`,
  );
  expect(fs.existsSync(path.join(project, `${source}.jsonl`))).toBe(true);
});

test('the Delete checks the rules again before it stops the Engine, and a Session that got busy meanwhile keeps its Engine and its files', async () => {
  deletes = createDeletes({
    db: store.db,
    claudeFolder: claude,
    temp,
    helper: { command: process.execPath, args: [recorder(), bin] },
    copiedPart: async () => ((refusals[source] = 'The Session is busy'), related()),
    sessions: { get: (sessionId) => sessions.find((item) => item.sessionId === sessionId), list: () => sessions, olderFiles: () => [], forks: (sessionId) => (sessionId === source ? [fork] : []), relist: () => {} },
    refusal: (sessionId) => refusals[sessionId] ?? null,
    stopEngine: async (sessionId) => void stopped.push(sessionId),
    now: () => clock,
  });
  expect(await deletes.run([source])).toEqual({ moved: [], kept: [{ sessionId: source, reason: 'The Session is busy' }], size: 0 });
  expect(stopped).toEqual([]);
  expect(binned()).toEqual([]);
});

test('a Session that gets busy after its side files moved keeps its transcript, and the reason names the files to restore', async () => {
  deletes = createDeletes({
    db: store.db,
    claudeFolder: claude,
    temp,
    helper: { command: process.execPath, args: [recorder(), bin] },
    copiedPart: async () => [],
    sessions: { get: (sessionId) => sessions.find((item) => item.sessionId === sessionId), list: () => sessions, olderFiles: () => [], forks: () => [], relist: () => {} },
    refusal: () => (fs.existsSync(path.join(project, source)) ? null : 'The Session is busy'),
    stopEngine: async () => {},
    now: () => clock,
  });
  const result = await deletes.run([source]);
  expect(result.kept[0]?.reason).toMatch(new RegExp(`^The Session is busy\\. Restore these from the Recycle Bin: .*${source}.*\\. Nothing was deleted for good\\.$`));
  expect(fs.existsSync(path.join(project, `${source}.jsonl`))).toBe(true);
});

test('the Delete refuses a Session when an older transcript of its app rewinds is open elsewhere, in the plan and at the Delete', async () => {
  refusals[older] = 'Another program has this Session open';
  expect((await deletes.plan([source])).sessions[0]?.refused).toBe('Another program has this Session open');
  expect(await deletes.run([source])).toEqual({ moved: [], kept: [{ sessionId: source, reason: 'Another program has this Session open' }], size: 0 });
  expect(binned()).toEqual([]);
});

test('the side store rows of a deleted Session stay 30 days and then go, but the usage rows stay, and a Session that comes back keeps its rows', async () => {
  const run = (sql: string, ...values: Array<string | number>): void => void store.db.prepare(sql).run(...values);
  run('INSERT INTO session_marks (session_id, pinned) VALUES (?, 1)', source);
  run("INSERT INTO usage_sessions (session_id, origin) VALUES (?, 'cli')", source);
  run('INSERT INTO session_marks (session_id, pinned) VALUES (?, 1)', fork);
  await deletes.run([source]);
  sessions = sessions.filter((item) => item.sessionId !== source);
  clock += 29 * 24 * 60 * 60 * 1000;
  deletes.cleanup();
  expect(store.db.prepare('SELECT count(*) AS n FROM session_marks WHERE session_id = ?').get(source)).toEqual({ n: 1 });
  clock += 2 * 24 * 60 * 60 * 1000;
  deletes.cleanup();
  expect(store.db.prepare('SELECT count(*) AS n FROM session_marks WHERE session_id = ?').get(source)).toEqual({ n: 0 });
  expect(store.db.prepare('SELECT count(*) AS n FROM usage_sessions WHERE session_id = ?').get(source)).toEqual({ n: 1 });
  expect(store.db.prepare('SELECT count(*) AS n FROM session_marks WHERE session_id = ?').get(fork)).toEqual({ n: 1 });
  expect(sessionTables.some((table) => table.table === 'deleted_sessions')).toBe(true);
});

test('the Delete copies only the copied part of each Fork from its source, not the other files of the source folder', async () => {
  write(path.join(project, source, 'subagents', 'agent-later.jsonl'), 'later');
  write(path.join(project, source, 'mcp-tasks', 'task.json'), 'task');
  await deletes.run([source]);
  expect(fs.readdirSync(path.join(project, fork)).sort()).toEqual(['subagents', 'tool-results']);
  expect(fs.readdirSync(path.join(project, fork, 'subagents'))).toEqual(['agent-a1.jsonl']);
});

test('an error in the Fork copy keeps that Session with the message, and the other Sessions of the call still go', async () => {
  const plain = '5e55a0f1-0000-4000-8000-00000000de04';
  write(path.join(project, `${plain}.jsonl`), 'p'.repeat(10));
  sessions.push(listed(plain));
  write(path.join(project, fork), 'a file where the Fork folder goes');
  const result = await deletes.run([source, plain]);
  expect(result.moved).toEqual([plain]);
  expect(result.kept.map((item) => item.sessionId)).toEqual([source]);
  expect(result.kept[0]?.reason).toMatch(/^The Delete stopped: /);
  expect(fs.existsSync(path.join(project, `${source}.jsonl`))).toBe(true);
});

test('the cleanup after 30 days also removes the saved Terminal output of a deleted Session', async () => {
  write(path.join(tmp, 'data', 'terminal-output', source, 't1.txt'), 'output');
  write(path.join(tmp, 'data', 'attachments', source, 'a.png'), 'png');
  await deletes.run([source]);
  sessions = sessions.filter((item) => item.sessionId !== source);
  clock += 31 * 24 * 60 * 60 * 1000;
  deletes.cleanup();
  expect(fs.existsSync(path.join(tmp, 'data', 'terminal-output', source))).toBe(false);
  expect(fs.existsSync(path.join(tmp, 'data', 'attachments', source))).toBe(false);
});

test('two runs for one Session at the same time give one move and one kept', async () => {
  const [first, second] = await Promise.all([deletes.run([source]), deletes.run([source])]);
  expect([...(first?.moved ?? []), ...(second?.moved ?? [])]).toEqual([source]);
  expect([...(first?.kept ?? []), ...(second?.kept ?? [])]).toEqual([{ sessionId: source, reason: 'A Delete of this Session is running.' }]);
});

test('a Delete of a middle Fork points the Fork link of each of its Forks to its own source, and the Session list reads the link again', async () => {
  const grand = '44444444-4444-4444-8444-444444444444';
  write(path.join(project, `${grand}.jsonl`), 'g'.repeat(10));
  sessions = [listed(source), listed(fork, { link: { kind: 'fork', source, forkPoint: 'p1' } }), listed(grand, { link: { kind: 'fork', source: fork, forkPoint: 'p2' } })];
  const relisted: string[] = [];
  deletes = createDeletes({
    db: store.db,
    claudeFolder: claude,
    temp,
    helper: { command: process.execPath, args: [recorder(), bin] },
    copiedPart: async () => [],
    sessions: {
      get: (sessionId) => sessions.find((item) => item.sessionId === sessionId),
      list: () => sessions,
      olderFiles: () => [],
      forks: (sessionId) => sessions.filter((item) => item.link?.kind === 'fork' && item.link.source === sessionId).map((item) => item.sessionId),
      relist: (sessionId) => void relisted.push(sessionId),
    },
    refusal: () => null,
    stopEngine: async () => {},
    now: () => clock,
  });
  expect((await deletes.run([fork])).kept).toEqual([]);
  expect(forkLinkReader(store.db)(grand)).toEqual({ source, forkPoint: 'p1' });
  expect(relisted).toEqual([grand]);
});
