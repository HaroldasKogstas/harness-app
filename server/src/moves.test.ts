import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { SessionListEvent } from '@harness/protocol/sessions';
import { migrations } from './migrations.ts';
import { findMoveTarget } from '@harness/protocol/sessions';
import { createMoves, type MovesOptions } from './moves.ts';
import { openSideStore, type SideStore } from './side-store.ts';
import { openSessionList, type CoreSessionList } from './sessions/session-list.ts';
import { watchTranscripts, type TranscriptWatcher } from './transcript/watcher.ts';

const repo = path.join(import.meta.dirname, '..', '..');
const fixtures = path.join(repo, 'test', 'fixtures', 'transcripts', 'sessions');
const sessionId = '5e55a0f1-0000-4000-8000-000000000001';

let tmp: string;
let claude: string;
let bin: string;
let target: string;
let oldFile: string;
let store: SideStore;
let watcher: TranscriptWatcher;
let list: CoreSessionList;
let events: SessionListEvent[];

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-moves-'));
  claude = path.join(tmp, 'claude');
  bin = path.join(tmp, 'bin');
  target = path.join(tmp, 'target');
  fs.mkdirSync(target);
  oldFile = path.join(claude, 'projects', 'C--work-research', `${sessionId}.jsonl`);
  fs.mkdirSync(path.dirname(oldFile), { recursive: true });
  fs.copyFileSync(path.join(fixtures, 'subagents.jsonl'), oldFile);
  fs.cpSync(path.join(fixtures, 'subagents'), path.join(path.dirname(oldFile), sessionId), { recursive: true });
  fs.mkdirSync(path.join(path.dirname(oldFile), sessionId, 'tool-results'));
  fs.writeFileSync(path.join(path.dirname(oldFile), sessionId, 'tool-results', 'call-1.txt'), 'output');
  store = openSideStore(path.join(tmp, 'data'), migrations);
  store.db.prepare('INSERT INTO session_marks (session_id, pinned) VALUES (?, 1)').run(sessionId);
  store.db.prepare('INSERT INTO session_launch (session_id, options, saved_at) VALUES (?, ?, 5)').run(sessionId, JSON.stringify({ cwd: 'C:\\work\\research', model: 'haiku' }));
  watcher = watchTranscripts({ claudeFolder: claude, db: store.db });
  list = openSessionList({ claudeFolder: claude, db: store.db, transcripts: watcher, device: 'PC-1' });
  await watcher.ready;
  await list.ready;
  events = [];
  list.subscribe((event) => events.push(event));
});

afterEach(async () => {
  await list.close();
  await watcher.close();
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

const movesWith = (options: Partial<MovesOptions> = {}) =>
  createMoves({ db: store.db, claudeFolder: claude, helper: { command: process.execPath, args: [path.join(repo, 'tools', 'fake-recycle-bin.ts'), bin] }, sessions: list, refusal: () => null, busy: () => false, idle: () => true, changes: () => () => {}, notice: () => {}, stopEngine: async () => {}, ...options });

const files = (folder: string): string[] => (fs.existsSync(folder) ? fs.readdirSync(folder, { recursive: true, encoding: 'utf8' }).sort() : []);

test('a move puts the transcript with a relocated line and the Session folder in the target project folder, keeps the ID and the side store rows, bins the old files, and never removes the Session from the list', async () => {
  const stopped: string[] = [];
  const before = fs.readFileSync(oldFile, 'utf8');
  const result = await movesWith({ stopEngine: async (id) => void stopped.push(id) }).run(sessionId, target);

  const newDir = path.join(claude, 'projects', target.replace(/[^a-zA-Z0-9]/g, '-'));
  const newFile = path.join(newDir, `${sessionId}.jsonl`);
  expect(result).toEqual({ folder: target, left: [] });
  expect(stopped).toEqual([sessionId]);
  expect(fs.readFileSync(newFile, 'utf8')).toBe(`${before}${JSON.stringify({ type: 'relocated', sessionId, relocatedCwd: target })}\n`);
  expect(files(path.join(newDir, sessionId))).toEqual(files(path.join(fixtures, 'subagents')).concat('tool-results', path.join('tool-results', 'call-1.txt')).sort());
  expect(files(newDir).filter((name) => name.endsWith('.moving'))).toEqual([]);
  expect(fs.existsSync(oldFile)).toBe(false);
  expect(fs.existsSync(path.join(path.dirname(oldFile), sessionId))).toBe(false);
  expect(fs.readdirSync(bin).map((name) => name.slice(37)).sort()).toEqual([sessionId, `${sessionId}.jsonl`]);
  await vi.waitFor(() => expect(list.get(sessionId)).toMatchObject({ file: newFile, folder: target, project: { path: target } }));
  expect(list.list().filter((session) => session.sessionId === sessionId)).toHaveLength(1);
  expect(events.filter((event) => event.type === 'session-removed')).toEqual([]);
  expect(store.db.prepare('SELECT pinned FROM session_marks WHERE session_id = ?').get(sessionId)).toEqual({ pinned: 1 });
  expect(store.db.prepare('SELECT options, saved_at FROM session_launch WHERE session_id = ?').get(sessionId)).toEqual({ options: JSON.stringify({ cwd: target, model: 'haiku' }), saved_at: 5 });
});

test('a move is refused with its reason while the Session is busy, for a Claude app Session, and when the target project folder already holds the Session', async () => {
  expect(movesWith({ busy: () => true }).check(sessionId, target)).toBe('The Session is busy');
  await expect(movesWith({ busy: () => true }).run(sessionId, target)).rejects.toThrow('The Session is busy');
  expect(movesWith({ sessions: { ...list, get: (id) => ({ ...(list.get(id) as NonNullable<ReturnType<typeof list.get>>), origin: 'app' }) } }).check(sessionId, target)).toMatch(/Claude app/);
  expect(movesWith().check(sessionId, path.join(tmp, 'nowhere'))).toMatch(/not on this PC/);
  const inWorktree = (folder: string) => movesWith({ sessions: { ...list, get: (id) => ({ ...(list.get(id) as NonNullable<ReturnType<typeof list.get>>), folder, worktree: folder }) } });
  expect(inWorktree(tmp).check(sessionId, target)).toMatch(/runs in a git worktree/);
  expect(inWorktree(path.join(tmp, 'deleted-worktree')).check(sessionId, target)).toBeNull();
  const taken = path.join(claude, 'projects', target.replace(/[^a-zA-Z0-9]/g, '-'), sessionId);
  fs.mkdirSync(taken, { recursive: true });
  expect(movesWith().check(sessionId, target)).toBe(`A file of this Session is already in the target project folder: ${taken}`);
  expect(fs.existsSync(oldFile)).toBe(true);
});

test('when the Recycle Bin does not take the old transcript, the copies go away, the side store rows come back, and the Session stays whole in its Project', async () => {
  const before = fs.readFileSync(oldFile, 'utf8');
  await expect(movesWith({ helper: { command: process.execPath, args: ['-e', 'process.exit(3)'] } }).run(sessionId, target)).rejects.toThrow(/^The Session stays in its Project\. The Recycle Bin did not take the old transcript/);

  const newDir = path.join(claude, 'projects', target.replace(/[^a-zA-Z0-9]/g, '-'));
  expect(files(newDir)).toEqual([]);
  expect(fs.readFileSync(oldFile, 'utf8')).toBe(before);
  expect(files(path.join(path.dirname(oldFile), sessionId))).toContain(path.join('tool-results', 'call-1.txt'));
  expect(store.db.prepare('SELECT options FROM session_launch WHERE session_id = ?').get(sessionId)).toEqual({ options: JSON.stringify({ cwd: 'C:\\work\\research', model: 'haiku' }) });
  await vi.waitFor(() => expect(list.list().filter((session) => session.sessionId === sessionId).map((session) => session.file)).toEqual([oldFile]));
  expect(list.get(sessionId)?.folder).toBe('C:\\work\\research');
  expect(events.filter((event) => event.type === 'session-removed')).toEqual([]);
});

test('a move target is the Project with the whole name, else the one Project that fits a part of the name in any case, or a folder path', () => {
  const projects = [
    { path: 'C:\\work\\demo-game', name: 'demo-game' },
    { path: 'C:\\work\\demo-game-tools', name: 'demo-game-tools' },
    { path: 'C:\\work\\notes', name: 'Notes' },
  ];
  expect(findMoveTarget('demo-game', projects)).toEqual({ folder: 'C:\\work\\demo-game', name: 'demo-game' });
  expect(findMoveTarget('NOT', projects)).toEqual({ folder: 'C:\\work\\notes', name: 'Notes' });
  expect(findMoveTarget('demo', projects)).toEqual({ error: 'More than one Project fits demo: demo-game, demo-game-tools. Type more of the name, or the folder path.' });
  expect(findMoveTarget('nothing', projects)).toMatchObject({ error: expect.stringMatching(/^No Project has the name nothing\./) });
  expect(findMoveTarget('"C:\\work\\other"', projects)).toEqual({ folder: 'C:\\work\\other', name: 'C:\\work\\other' });
});

test('whenIdle checks without the busy refusal, waits for the idle state, and checks again before the move', async () => {
  let idle = false;
  let busy = true;
  let changed = (_sessionId: string): void => {};
  const notices: string[] = [];
  const moves = movesWith({ busy: () => busy, idle: () => idle, notice: (_id, text) => void notices.push(text), changes: (listener) => ((changed = listener), () => {}) });
  expect(moves.check(sessionId, target)).toBe('The Session is busy');
  expect(moves.whenIdle(sessionId, path.join(tmp, 'nowhere'))).toMatch(/not on this PC/);
  expect(moves.whenIdle(sessionId, target)).toBeNull();
  changed(sessionId);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(fs.existsSync(oldFile)).toBe(true);
  idle = true;
  changed(sessionId);
  await vi.waitFor(() => expect(notices).toEqual(['The Session is busy']));
  expect(fs.existsSync(oldFile)).toBe(true);
  busy = false;
  expect(moves.whenIdle(sessionId, target)).toBeNull();
  await vi.waitFor(() => expect(notices).toEqual(['The Session is busy', `The Session moved to ${target}.`]), { timeout: 20_000 });
  expect(fs.existsSync(oldFile)).toBe(false);
});
