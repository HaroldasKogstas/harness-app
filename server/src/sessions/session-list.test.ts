import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ListedSession, SessionListEvent } from '@harness/extension-api';
import { openAppRecords, type AppRecords } from '../app-data/app-records.ts';
import { createDeletes } from '../deletes.ts';
import { migrations } from '../migrations.ts';
import { followFolder } from '../moves.ts';
import { openTabs, type TabStore } from '../tabs.ts';
import { createSentPrompts, type SentPrompts } from '../sent-prompts.ts';
import { openSideStore, type SideStore } from '../side-store.ts';
import { readSession } from '../transcript/reader.ts';
import { watchTranscripts, type TranscriptWatcher } from '../transcript/watcher.ts';
import { openSessionList, type CoreSessionList, type SessionListOptions } from './session-list.ts';

const fixtures = path.join(import.meta.dirname, '..', '..', '..', 'test', 'fixtures', 'transcripts', 'sessions');
const id = (n: number): string => `5e55a0f1-0000-4000-8000-${String(n).padStart(12, '0')}`;

let tmp: string;
let claudeFolder: string;
let store: SideStore;
const running: Array<{ watcher: TranscriptWatcher; list: CoreSessionList; appRecords?: AppRecords }> = [];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-sessions-'));
  claudeFolder = path.join(tmp, 'claude');
  fs.mkdirSync(path.join(claudeFolder, 'projects'), { recursive: true });
  store = openSideStore(path.join(tmp, 'data'), migrations);
});

afterEach(async () => {
  await stop();
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

async function start({ repos, device = 'PC-1', sentPrompts, appData = false, forkLinks, imports, moved, goneMs }: { repos?: SessionListOptions['repos']; device?: string; sentPrompts?: SentPrompts; appData?: boolean; forkLinks?: (sessionId: string) => { source: string; forkPoint: string | null } | null; imports?: SessionListOptions['imports']; moved?: SessionListOptions['moved']; goneMs?: number } = {}): Promise<CoreSessionList> {
  const watcher = watchTranscripts({ claudeFolder, db: store.db, sentPrompts });
  const appRecords = appData ? openAppRecords({ env: { LOCALAPPDATA: path.join(tmp, 'Local'), APPDATA: path.join(tmp, 'Roaming') }, events: { emit: () => {} } }) : undefined;
  const list = openSessionList({ claudeFolder, db: store.db, transcripts: watcher, device, sentPrompts, appRecords, forkLinks, ...(imports === undefined ? {} : { imports }), ...(moved === undefined ? {} : { moved }), ...(goneMs === undefined ? {} : { goneMs }), ...(repos === undefined ? {} : { repos }) });
  running.push({ watcher, list, appRecords });
  await watcher.ready;
  await appRecords?.ready;
  await list.ready;
  return list;
}

async function stop(): Promise<void> {
  for (const { watcher, list, appRecords } of running.splice(0)) {
    await list.close();
    await appRecords?.close();
    await watcher.close();
  }
}

function writeRecord(record: string, fields: Record<string, unknown>): void {
  const folder = path.join(tmp, 'Local', 'Claude-Data', 'claude_test', 'claude-code-sessions', 'account-1', 'org-1');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, `${record}.json`), JSON.stringify(fields));
}

function transcriptPath(sessionId: string, projectFolder = 'C--work-demo'): string {
  return path.join(claudeFolder, 'projects', projectFolder, `${sessionId}.jsonl`);
}

function copyFixture(name: string, sessionId: string, projectFolder?: string): string {
  const file = transcriptPath(sessionId, projectFolder);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.copyFileSync(path.join(fixtures, `${name}.jsonl`), file);
  return file;
}

type Line = Record<string, unknown>;

const at = (second: number): string => new Date(Date.UTC(2026, 9, 20, 12, 0, second)).toISOString();

const message = (uuid: string, parentUuid: string | null, extra: Line): Line => ({
  parentUuid,
  isSidechain: false,
  uuid,
  timestamp: at(0),
  entrypoint: 'cli',
  cwd: 'C:\\work\\demo',
  version: '2.1.316',
  ...extra,
});

const prompt = (uuid: string, parentUuid: string | null, text: string, extra: Line = {}): Line =>
  message(uuid, parentUuid, { type: 'user', message: { role: 'user', content: text }, origin: { kind: 'human' }, promptSource: 'typed', ...extra });

const jsonl = (lines: readonly Line[]): string => lines.map((line) => `${JSON.stringify(line)}\n`).join('');

function writeTranscript(sessionId: string, lines: readonly Line[], projectFolder?: string): string {
  const file = transcriptPath(sessionId, projectFolder);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, jsonl(lines));
  return file;
}

const byId = <T>(list: CoreSessionList, pick: (session: ListedSession) => T): Record<string, T> =>
  Object.fromEntries(list.list().map((session) => [session.sessionId, pick(session)]));

test('the repo of a Project comes in as one message for all its Sessions, and the next start knows it at once', async () => {
  for (const number of [1, 2]) writeTranscript(id(number), [prompt(`p${number}`, null, 'Fix the build')]);
  const known = new Map<string, string | null>();
  const listeners = new Set<(project: string) => void>();
  const seeded: Array<[string, string | null]> = [];
  const repos: SessionListOptions['repos'] = {
    of: (project) => known.get(project) ?? null,
    seed: (project, repo) => void (seeded.push([project, repo]), known.set(project, repo)),
    subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)),
  };
  const list = await start({ repos });
  const events: SessionListEvent[] = [];
  const found: Array<Record<string, string | null>> = [];
  list.subscribe((event) => events.push(event));
  list.onRepos((next) => found.push(next));
  known.set('C:\\work\\demo', 'github.com/demo/game');
  for (const listener of listeners) listener('C:\\work\\demo');
  expect(byId(list, (session) => session.project?.repo)).toEqual({ [id(1)]: 'github.com/demo/game', [id(2)]: 'github.com/demo/game' });
  await expect.poll(() => found).toEqual([{ 'C:\\work\\demo': 'github.com/demo/game' }]);
  expect(events).toEqual([]);
  await stop();
  known.clear();
  seeded.length = 0;
  expect(byId(await start({ repos }), (session) => session.project?.repo)).toEqual({ [id(1)]: 'github.com/demo/game', [id(2)]: 'github.com/demo/game' });
  expect(seeded[0]).toEqual(['C:\\work\\demo', 'github.com/demo/game']);
});

test('the list holds one Session for each main transcript, and a Subagent transcript is not a Session', async () => {
  copyFixture('cli-rewind', id(1));
  copyFixture('subagents', id(2));
  fs.cpSync(path.join(fixtures, 'subagents'), path.join(path.dirname(transcriptPath(id(2))), id(2)), { recursive: true });

  const list = await start();

  expect(list.list().map((session) => session.sessionId).sort()).toEqual([id(1), id(2)]);
  expect(list.list().find((session) => session.sessionId === id(1))?.file).toBe(transcriptPath(id(1)));
});

test('a Fork link that the side store keeps comes first, with its fork point', async () => {
  writeTranscript(id(1), [prompt('u1', null, 'The made-up source.')]);
  writeTranscript(id(2), [prompt('v1', null, 'The made-up Fork.')]);
  const list = await start({ forkLinks: (sessionId) => (sessionId === id(2) ? { source: id(1), forkPoint: 'u1' } : null) });
  expect(list.links(id(2)).link).toEqual({ kind: 'fork', source: id(1), forkPoint: 'u1' });
  expect(list.links(id(1)).forks).toEqual([id(2)]);
});

test('an imported Session carries its import record and the link of its manifest, and a relist shows a new record', async () => {
  writeTranscript(id(1), [prompt('u1', null, 'The made-up import.')]);
  let failed: string | null = null;
  const list = await start({ imports: { record: (sessionId) => (sessionId === id(1) ? { at: 5, file: 'talk.zip', resumeFailed: failed, engineVersion: '2.1.316' } : null), link: (sessionId) => (sessionId === id(1) ? { kind: 'child', parent: 'far-away' } : null) } });
  expect(list.links(id(1)).link).toEqual({ kind: 'child', parent: 'far-away' });
  expect(list.get(id(1))?.imported).toEqual({ at: 5, file: 'talk.zip', resumeFailed: null, engineVersion: '2.1.316' });
  failed = 'It cannot resume here.';
  list.relist(id(1));
  expect(list.get(id(1))?.imported?.resumeFailed).toBe('It cannot resume here.');
});

test('the Session name is the latest custom-title, else the latest ai-title, else the first Prompt, else the first command, and never a name field of the Claude app', async () => {
  copyFixture('app', id(1));
  writeTranscript(id(2), [prompt('p1', null, 'Make a plan.'), { type: 'ai-title', aiTitle: 'Old title' }, { type: 'ai-title', aiTitle: 'Plan the work' }, { type: 'agent-name', agentName: 'Agent name' }]);
  fs.mkdirSync(path.join(path.dirname(transcriptPath(id(2))), id(2)));
  fs.writeFileSync(path.join(path.dirname(transcriptPath(id(2))), id(2), 'custom-title.json'), JSON.stringify({ customTitle: 'App name' }));
  copyFixture('cli-rewind', id(3));
  copyFixture('command-only', id(4));
  writeTranscript(id(5), [prompt('p1', null, 'Hello'), { type: 'custom-title', customTitle: 'First' }, { type: 'ai-title', aiTitle: 'AI' }, { type: 'custom-title', customTitle: 'Second' }]);
  writeTranscript(id(6), [prompt('p1', null, '  Fall back to me  '), { type: 'custom-title', customTitle: 'Named' }, { type: 'custom-title', customTitle: ' ' }]);
  writeTranscript(id(7), [prompt('p1', null, 'x'.repeat(300))]);

  const list = await start();

  expect(byId(list, (session) => session.name)).toEqual({
    [id(1)]: 'Build fix',
    [id(2)]: 'Plan the work',
    [id(3)]: 'Make a small todo app.',
    [id(4)]: '/effort high',
    [id(5)]: 'Second',
    [id(6)]: 'Fall back to me',
    [id(7)]: `${'x'.repeat(60)}…`,
  });
});

test('a Session with no title is named by a short form of its first Prompt: no leading slash command, one space for each run of white space, and a cut on a word boundary near 60 characters, with the longer text for the hover', async () => {
  const ask = "The beam of the lighthouse on the start page turns far too slowly - specifically, one full turn takes more than ten seconds.";
  const skill = (uuid: string, name: string, args: string): Line =>
    message(uuid, null, { type: 'user', message: { role: 'user', content: `<command-message>${name}</command-message>\n<command-name>/${name}</command-name>\n<command-args>${args}</command-args>` }, entrypoint: 'sdk-ts' });
  writeTranscript(id(1), [skill('s1', 'mattpocock-skills:grill-with-docs', ask)]);
  writeTranscript(id(2), [prompt('p1', null, '  /grill-with-docs\n\n  Make   the beam\tbrighter  ')]);
  writeTranscript(id(3), [skill('s1', 'grill-with-docs', '')]);
  writeTranscript(id(4), [skill('s1', 'mattpocock-skills:grill-with-docs', ask), { type: 'ai-title', aiTitle: 'Brighter lighthouse beam' }]);
  writeTranscript(id(5), [prompt('p1', null, 'Short and plain.')]);
  writeTranscript(id(6), [prompt('p1', null, '/home/me is a folder, not a command')]);
  writeTranscript(id(7), [prompt('p1', null, '/effort high')]);

  const list = await start();

  expect(byId(list, (session) => [session.name, session.longName ?? null])).toEqual({
    [id(7)]: ['/effort high', null],
    [id(1)]: ["The beam of the lighthouse on the start page turns far too…", `/mattpocock-skills:grill-with-docs ${ask}`],
    [id(2)]: ['Make the beam brighter', '/grill-with-docs\n\n  Make   the beam\tbrighter'],
    [id(3)]: ['/grill-with-docs', null],
    [id(4)]: ['Brighter lighthouse beam', null],
    [id(5)]: ['Short and plain.', null],
    [id(6)]: ['/home/me is a folder, not a command', null],
  });
});

test('a Session whose first Prompt starts with system reminder blocks is named by the words of the user, and a Prompt of only reminders does not count', async () => {
  const reminder = '<system-reminder>\nLinked sessions now: none.\n</system-reminder>';
  writeTranscript(id(1), [prompt('p1', null, '', { message: { role: 'user', content: [{ type: 'text', text: reminder }, { type: 'text', text: 'Feed the made-up gamma' }] } })]);
  writeTranscript(id(2), [prompt('p1', null, reminder), prompt('p2', 'p1', 'Fix the build of the demo')]);

  const list = await start();

  expect(byId(list, (session) => session.name)).toEqual({ [id(1)]: 'Feed the made-up gamma', [id(2)]: 'Fix the build of the demo' });
});

test('a Session that starts with a skill and no text is named by the skill, not by a short later Prompt such as "go", and a local command before the first Prompt does not count', async () => {
  const user = (uuid: string, parentUuid: string | null, content: string, extra: Line = {}): Line => message(uuid, parentUuid, { type: 'user', message: { role: 'user', content }, entrypoint: 'sdk-ts', ...extra });
  const reply = (uuid: string, parentUuid: string, text: string): Line => message(uuid, parentUuid, { type: 'assistant', message: { id: `m-${uuid}`, role: 'assistant', content: [{ type: 'text', text }] } });
  writeTranscript(id(1), [
    user('s1', null, '<command-message>prepare-for-merge</command-message>\n<command-name>/prepare-for-merge</command-name>'),
    user('s2', 's1', 'I am about to merge this branch into the shared branch. Prepare it for that reader.', { isMeta: true }),
    reply('r1', 's2', 'I will make a plan. Say go.'),
    prompt('p1', 'r1', 'go'),
  ]);
  writeTranscript(id(2), [
    user('c1', null, '<command-name>/model</command-name>\n<command-message>model</command-message>\n<command-args></command-args>'),
    user('c2', 'c1', '<local-command-stdout>Set model to Opus</local-command-stdout>'),
    prompt('p1', 'c2', 'Make a small todo app.'),
  ]);

  const list = await start();

  expect(byId(list, (session) => session.name)).toEqual({ [id(1)]: '/prepare-for-merge', [id(2)]: 'Make a small todo app.' });
});

test('a Session has no usable name when it has no title and starts with a skill or only commands, or its first Prompt has fewer than 4 words after a command; a made name comes after the titles and before the first Prompt', async () => {
  const user = (uuid: string, parentUuid: string | null, content: string, extra: Line = {}): Line => message(uuid, parentUuid, { type: 'user', message: { role: 'user', content }, ...extra });
  const skill = [user('s1', null, '<command-message>prepare-for-merge</command-message>\n<command-name>/prepare-for-merge</command-name>'), user('s2', 's1', 'Prepare the branch.', { isMeta: true }), prompt('p1', 's2', 'go')];
  writeTranscript(id(1), skill);
  writeTranscript(id(2), [prompt('p1', null, 'go on now')]);
  writeTranscript(id(3), [prompt('p1', null, 'Make a small todo app.')]);
  writeTranscript(id(4), [prompt('p1', null, '/grill-with-docs the reveal')]);
  writeTranscript(id(5), [prompt('p1', null, '/grill-with-docs make the beam brighter')]);
  writeTranscript(id(6), [prompt('p1', null, 'fix it'), { type: 'ai-title', aiTitle: 'Fix the login check' }]);
  writeTranscript(id(7), [...skill, { type: 'custom-title', customTitle: 'Merge prep' }]);
  writeTranscript(id(8), [user('c1', null, '<command-name>/model</command-name>\n<command-message>model</command-message>\n<command-args></command-args>')]);

  const list = await start();

  expect(Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((n) => [n, list.nameless(id(n))]))).toEqual({ 1: true, 2: true, 3: false, 4: true, 5: false, 6: false, 7: false, 8: true });

  const made = store.db.prepare('INSERT INTO made_names (session_id, name, tries, tried_at) VALUES (?, ?, 1, 0)');
  for (const n of [1, 2, 3, 6, 7]) made.run(id(n), `Made ${n}`);
  for (const n of [1, 2, 3, 6, 7]) list.relist(id(n));

  expect(Object.fromEntries([1, 2, 3, 6, 7].map((n) => [n, list.get(id(n))?.name]))).toEqual({ 1: 'Made 1', 2: 'Made 2', 3: 'Made 3', 6: 'Fix the login check', 7: 'Merge prep' });
});

test('the Origin comes from the first entrypoint: claude-desktop is App, sdk-ts is Harness, and cli or any other entrypoint is CLI', async () => {
  copyFixture('app', id(1));
  copyFixture('sdk-ts', id(2));
  copyFixture('cli-rewind', id(3));
  writeTranscript(id(4), [prompt('p1', null, 'Hello', { entrypoint: 'claude-vscode' }), prompt('p2', 'p1', 'Again', { entrypoint: 'claude-desktop' })]);

  const list = await start();

  expect(byId(list, (session) => session.origin)).toEqual({ [id(1)]: 'app', [id(2)]: 'harness', [id(3)]: 'cli', [id(4)]: 'cli' });
});

function record(list: CoreSessionList): SessionListEvent[] {
  const events: SessionListEvent[] = [];
  list.subscribe((event) => events.push(event));
  return events;
}

const shapes = (events: readonly SessionListEvent[]): Array<[string, string, string | null]> =>
  events.map((event) => (event.type === 'session-removed' ? [event.type, event.sessionId, null] : [event.type, event.session.sessionId, event.session.name]));

test('live events add, change, and remove Sessions, and a transcript that comes back brings its Session back', async () => {
  const list = await start();
  const events = record(list);

  const file = writeTranscript(id(1), [prompt('p1', null, 'Hello')]);
  await vi.waitFor(() => expect(shapes(events)).toEqual([['session-added', id(1), 'Hello']]));

  fs.appendFileSync(file, jsonl([{ type: 'custom-title', customTitle: 'Renamed' }]));
  await vi.waitFor(() => expect(shapes(events).at(-1)).toEqual(['session-changed', id(1), 'Renamed']));

  fs.rmSync(file);
  await vi.waitFor(() => expect(shapes(events).at(-1)).toEqual(['session-removed', id(1), null]), { timeout: 5000 });
  expect(list.list()).toEqual([]);

  writeTranscript(id(1), [prompt('p1', null, 'Hello'), { type: 'custom-title', customTitle: 'Back again' }]);
  await vi.waitFor(() => expect(shapes(events).at(-1)).toEqual(['session-added', id(1), 'Back again']));
  expect(list.list().map((session) => session.name)).toEqual(['Back again']);
});

test('get finds a Session by its ID with no walk over the list, also after its transcript leaves and comes back', async () => {
  for (let n = 1; n <= 3; n++) writeTranscript(id(n), [prompt(`p${n}`, null, `Prompt ${n}`)]);
  const list = await start();
  const values = vi.spyOn(Map.prototype, 'values');
  for (let i = 0; i < 1000; i++) for (let n = 1; n <= 4; n++) list.get(id(n));
  const walks = values.mock.calls.length;
  values.mockRestore();
  expect(walks).toBe(0);
  for (let n = 1; n <= 3; n++) expect(list.get(id(n))).toEqual(list.list().find((session) => session.sessionId === id(n)));
  expect(list.get(id(4))).toBeUndefined();

  fs.rmSync(transcriptPath(id(2)));
  await vi.waitFor(() => expect(list.get(id(2))).toBeUndefined(), { timeout: 5000 });
  writeTranscript(id(2), [prompt('p2', null, 'Back again')]);
  await vi.waitFor(() => expect(list.get(id(2))?.name).toBe('Back again'));
});

const worktreeFolder = 'C--work-demo-worktree-02';
const worktreeCwd = 'C:\\work\\demo-worktree-02';

async function startWithTab(goneMs: number): Promise<{ list: CoreSessionList; tabs: TabStore; events: SessionListEvent[]; watcher: TranscriptWatcher }> {
  store.db.prepare('INSERT INTO session_folders (session_id, folder) VALUES (?, ?)').run(id(1), 'C:\\work\\demo');
  store.db.prepare('INSERT INTO session_launch (session_id, options, saved_at) VALUES (?, ?, ?)').run(id(1), JSON.stringify({ cwd: 'C:\\work\\demo', model: 'opus' }), 1);
  const list = await start({ moved: (sessionId, folder) => followFolder(store.db, sessionId, folder), goneMs });
  const tabs = openTabs(store.db, Date.now, (sessionId) => list.get(sessionId) !== undefined);
  list.subscribe((event) => {
    if (event.type === 'session-removed') tabs.gone(event.sessionId);
  });
  tabs.openSession(id(1));
  const watcher = running.at(-1)?.watcher as TranscriptWatcher;
  return { list, tabs, events: record(list), watcher };
}

const activeSession = (tabs: TabStore): string | null | undefined => {
  const state = tabs.state();
  return state.tabs.find((tab) => tab.id === state.active)?.sessionId;
};

const goneOnce = (watcher: TranscriptWatcher): Promise<void> =>
  new Promise((resolve) => {
    const off = watcher.subscribe((event) => {
      if (event.type !== 'gone') return;
      off();
      resolve();
    });
  });

test.each(['gone then added', 'added then gone', 'a copy with a later delete'] as const)('a transcript that moves to another Project folder with the same Session ID keeps its Session and its Tab (%s), and its folder rows follow the new folder', async (order) => {
  writeTranscript(id(1), [prompt('p1', null, 'Fix the build')]);
  const { list, tabs, events, watcher } = await startWithTab(300);
  const moved = [prompt('p1', null, 'Fix the build'), { type: 'relocated', sessionId: id(1), relocatedCwd: worktreeCwd }, prompt('p2', 'p1', 'Go on', { cwd: worktreeCwd })];

  if (order === 'gone then added') {
    const gone = goneOnce(watcher);
    fs.rmSync(transcriptPath(id(1)));
    await gone;
    writeTranscript(id(1), moved, worktreeFolder);
  } else {
    writeTranscript(id(1), moved, worktreeFolder);
    await vi.waitFor(() => expect(events.some((event) => event.type !== 'session-removed' && event.session.file === transcriptPath(id(1), worktreeFolder))).toBe(true));
    if (order === 'a copy with a later delete') await new Promise((resolve) => setTimeout(resolve, 500));
    fs.rmSync(transcriptPath(id(1)));
  }

  await vi.waitFor(() => expect(list.get(id(1))).toMatchObject({ file: transcriptPath(id(1), worktreeFolder), folder: worktreeCwd }));
  await vi.waitFor(() => expect(list.list().map((session) => session.sessionId)).toEqual([id(1)]));
  await new Promise((resolve) => setTimeout(resolve, 600));
  expect(events.filter((event) => event.type === 'session-removed')).toEqual([]);
  expect(activeSession(tabs)).toBe(id(1));
  expect(list.list().map((session) => session.folder)).toEqual([worktreeCwd]);
  expect(store.db.prepare('SELECT folder FROM session_folders WHERE session_id = ?').get(id(1))).toEqual({ folder: worktreeCwd });
  expect(JSON.parse(String(store.db.prepare('SELECT options FROM session_launch WHERE session_id = ?').get(id(1))?.options))).toEqual({ cwd: worktreeCwd, model: 'opus' });
});

test('the recorded folder and the launch folder follow the newest relocated line, also when it comes after the moved file, there and back', async () => {
  writeTranscript(id(1), [prompt('p1', null, 'Fix the build')]);
  const { list, watcher } = await startWithTab(300);
  const rows = (): [unknown, unknown] => [
    store.db.prepare('SELECT folder FROM session_folders WHERE session_id = ?').get(id(1))?.folder,
    (JSON.parse(String(store.db.prepare('SELECT options FROM session_launch WHERE session_id = ?').get(id(1))?.options)) as { cwd: string }).cwd,
  ];
  const move = async (from: string | undefined, to: string | undefined, lines: Line[]): Promise<void> => {
    const gone = goneOnce(watcher);
    fs.rmSync(transcriptPath(id(1), from));
    await gone;
    writeTranscript(id(1), lines, to);
    await vi.waitFor(() => expect(list.get(id(1))?.file).toBe(transcriptPath(id(1), to)));
  };

  await move(undefined, worktreeFolder, [prompt('p1', null, 'Fix the build')]);
  fs.appendFileSync(transcriptPath(id(1), worktreeFolder), jsonl([{ type: 'relocated', sessionId: id(1), relocatedCwd: worktreeCwd }]));
  await vi.waitFor(() => expect(rows()).toEqual([worktreeCwd, worktreeCwd]));
  await vi.waitFor(() => expect(list.get(id(1))?.folder).toBe(worktreeCwd));

  await move(worktreeFolder, undefined, [prompt('p1', null, 'Fix the build'), { type: 'relocated', sessionId: id(1), relocatedCwd: worktreeCwd }]);
  fs.appendFileSync(transcriptPath(id(1)), jsonl([{ type: 'relocated', sessionId: id(1), relocatedCwd: 'C:\\work\\demo' }]));
  await vi.waitFor(() => expect(rows()).toEqual(['C:\\work\\demo', 'C:\\work\\demo']));
  await vi.waitFor(() => expect(list.get(id(1))?.folder).toBe('C:\\work\\demo'));
});

test('a start of the list and new lines of old transcripts with relocated lines record no folder', async () => {
  writeTranscript(id(1), [prompt('p1', null, 'Fix the build'), { type: 'relocated', sessionId: id(1), relocatedCwd: worktreeCwd }]);
  writeTranscript(id(2), [prompt('q1', null, 'Fix the tests'), { type: 'relocated', sessionId: id(2), relocatedCwd: 'C:\\work\\other' }], worktreeFolder);
  const calls: Array<[string, string]> = [];
  for (const round of [1, 2]) {
    const list = await start({ moved: (sessionId, folder) => calls.push([sessionId, folder]) });
    expect(list.list()).toHaveLength(2);
    fs.appendFileSync(transcriptPath(id(1)), jsonl([prompt(`p${round + 1}`, `p${round}`, `More ${round}`)]));
    await vi.waitFor(() => expect(list.get(id(1))?.length).toBe(round + 1));
    await stop();
  }
  expect(calls).toEqual([]);
});

test('a Delete in the Harness removes the Session and takes its Tab back at once, also right after a move, while a file that goes from outside waits for the hold', async () => {
  writeTranscript(id(1), [prompt('p1', null, 'Fix the build')]);
  writeTranscript(id(2), [prompt('q1', null, 'Fix the tests')]);
  const { list, tabs, events, watcher } = await startWithTab(60_000);
  const deletes = createDeletes({
    db: store.db,
    claudeFolder,
    temp: path.join(tmp, 'temp'),
    helper: { command: process.execPath, args: [path.join(import.meta.dirname, '..', '..', '..', 'tools', 'fake-recycle-bin.ts'), path.join(tmp, 'bin')] },
    sessions: { get: list.get, list: list.list, olderFiles: list.olderFiles, forks: () => [], relist: list.relist, removing: list.removing },
    refusal: () => null,
    stopEngine: async () => {},
    copiedPart: async () => [],
  });

  const gone = goneOnce(watcher);
  fs.rmSync(transcriptPath(id(1)));
  await gone;
  writeTranscript(id(1), [prompt('p1', null, 'Fix the build'), { type: 'relocated', sessionId: id(1), relocatedCwd: worktreeCwd }], worktreeFolder);
  await vi.waitFor(() => expect(list.get(id(1))?.file).toBe(transcriptPath(id(1), worktreeFolder)));
  expect(activeSession(tabs)).toBe(id(1));

  expect(await deletes.run([id(1)])).toMatchObject({ moved: [id(1)], kept: [] });
  await vi.waitFor(() => expect(events.filter((event) => event.type === 'session-removed')).toEqual([{ type: 'session-removed', sessionId: id(1) }]), { timeout: 3000 });
  expect(list.get(id(1))).toBeUndefined();
  expect(activeSession(tabs)).toBeNull();

  const outside = goneOnce(watcher);
  fs.rmSync(transcriptPath(id(2)));
  await outside;
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(list.get(id(2))?.sessionId).toBe(id(2));
  expect(events.filter((event) => event.type === 'session-removed')).toHaveLength(1);
});

test('a transcript that goes and does not come back removes its Session after a short time, and its Tab goes back', async () => {
  writeTranscript(id(1), [prompt('p1', null, 'Fix the build')]);
  const { list, tabs, events, watcher } = await startWithTab(300);

  const gone = goneOnce(watcher);
  fs.rmSync(transcriptPath(id(1)));
  await gone;
  expect(list.get(id(1))?.sessionId).toBe(id(1));
  expect(activeSession(tabs)).toBe(id(1));

  await vi.waitFor(() => expect(events).toEqual([{ type: 'session-removed', sessionId: id(1) }]));
  expect(list.get(id(1))).toBeUndefined();
  expect(list.list()).toEqual([]);
  expect(activeSession(tabs)).toBeNull();
});

test('the side store records the Origin and the Device when the Harness first sees a Session, and they never change after that', async () => {
  const file = copyFixture('cli-rewind', id(1));
  let list = await start({ device: 'PC-1' });
  expect(byId(list, (session) => [session.origin, session.device])).toEqual({ [id(1)]: ['cli', 'PC-1'] });

  fs.writeFileSync(file, jsonl([prompt('p1', null, 'Now from the app', { entrypoint: 'claude-desktop' })]));
  await vi.waitFor(() => expect(byId(list, (session) => session.name)).toEqual({ [id(1)]: 'Now from the app' }));
  expect(byId(list, (session) => [session.origin, session.device])).toEqual({ [id(1)]: ['cli', 'PC-1'] });

  await stop();
  list = await start({ device: 'PC-2' });
  expect(byId(list, (session) => [session.origin, session.device])).toEqual({ [id(1)]: ['cli', 'PC-1'] });
});

test('a Session that the engine server records as started by the Harness has the Origin Harness, whatever its entrypoint', async () => {
  const list = await start();

  list.recordOrigin(id(1), 'harness');
  writeTranscript(id(1), [prompt('p1', null, 'Hello', { entrypoint: 'cli' })]);

  await vi.waitFor(() => expect(byId(list, (session) => [session.origin, session.device])).toEqual({ [id(1)]: ['harness', 'PC-1'] }));
});

test('an Origin from the process check goes into the side store one time, before the first message line, and the side store then knows the Session', async () => {
  const list = await start();
  expect(list.originKnown(id(1))).toBe(false);

  list.recordOrigin(id(1), 'rider');
  list.recordOrigin(id(1), 'harness');
  writeTranscript(id(1), [prompt('p1', null, 'Hello', { entrypoint: 'cli' })]);

  await vi.waitFor(() => expect(byId(list, (session) => [session.origin, session.device])).toEqual({ [id(1)]: ['rider', 'PC-1'] }));
  expect(list.originKnown(id(1))).toBe(true);
});

test('a start after the first builds the list from its side store record with no full read of the store, and the catch-up brings what changed while the Harness was off', async () => {
  const same = copyFixture('cli-rewind', id(1));
  const grown = copyFixture('app', id(2));
  const deleted = copyFixture('command-only', id(3));
  await start();
  await stop();

  fs.writeFileSync(same, fs.readFileSync(same, 'utf8').replace('Make a small todo app.', 'Make a large todo app.'));
  fs.appendFileSync(grown, jsonl([{ type: 'custom-title', customTitle: 'Renamed while off' }]));
  fs.rmSync(deleted);
  writeTranscript(id(4), [prompt('p1', null, 'New while off')]);
  const list = await start();

  await vi.waitFor(() =>
    expect(byId(list, (session) => session.name)).toEqual({
      [id(1)]: 'Make a small todo app.',
      [id(2)]: 'Renamed while off',
      [id(4)]: 'New while off',
    }),
  );
});

test('the list makes its own first fill also when the transcript watcher started on this side store before', async () => {
  copyFixture('cli-rewind', id(1));
  const watcher = watchTranscripts({ claudeFolder, db: store.db });
  await watcher.ready;
  await watcher.close();

  const list = await start();

  expect(byId(list, (session) => session.name)).toEqual({ [id(1)]: 'Make a small todo app.' });
});

test('the Project and the Session folder are the cwd of the first message line, moved only by the last relocated line, and never the project folder name', async () => {
  copyFixture('app', id(1), 'C--some-other-name');
  copyFixture('cli-rewind', id(2), 'C--wrong');

  const list = await start();

  expect(byId(list, (session) => [session.project?.path, session.project?.name, session.folder])).toEqual({
    [id(1)]: ['C:\\work\\app3', 'app3', 'C:\\work\\app3'],
    [id(2)]: ['C:\\work\\todo', 'todo', 'C:\\work\\todo'],
  });
});

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    windowsHide: true,
    stdio: 'ignore',
    env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_'))),
  });
}

test('all worktrees of one git repo give one Project under the main repo, and a Project whose folder is gone stays with the folder gone fact', async () => {
  const repo = path.join(tmp, 'repos', 'main');
  const worktree = path.join(repo, '.claude', 'worktrees', 'wt');
  fs.mkdirSync(repo, { recursive: true });
  git(repo, 'init', '--quiet');
  git(repo, 'commit', '--quiet', '--allow-empty', '-m', 'Start');
  git(repo, 'worktree', 'add', '--quiet', '-b', 'wt', worktree);
  const gone = path.join(tmp, 'repos', 'gone');
  writeTranscript(id(1), [prompt('p1', null, 'In the main repo', { cwd: repo })]);
  writeTranscript(id(2), [prompt('p1', null, 'In the worktree', { cwd: worktree })]);
  writeTranscript(id(3), [prompt('p1', null, 'In a gone folder', { cwd: gone })]);
  const places = (list: CoreSessionList) => byId(list, (session) => [session.project, session.folder, session.worktree]);
  const main = { path: repo, name: 'main', folderGone: false };

  expect(places(await start())).toEqual({
    [id(1)]: [main, repo, null],
    [id(2)]: [main, worktree, worktree],
    [id(3)]: [{ path: gone, name: 'gone', folderGone: true }, gone, null],
  });

  await stop();
  fs.rmSync(worktree, { recursive: true, force: true });
  expect(places(await start())[id(2)]).toEqual([main, worktree, worktree]);
});

test('a worktree that goes keeps its Sessions under the main repo also after a new first fill, and a Session that the list first sees after its worktree went goes under the repo that holds the folder', async () => {
  const repo = path.join(tmp, 'repos', 'main');
  const worktree = path.join(repo, '.claude', 'worktrees', 'wt');
  const outside = path.join(tmp, 'repos', 'main-wt');
  fs.mkdirSync(repo, { recursive: true });
  git(repo, 'init', '--quiet');
  git(repo, 'commit', '--quiet', '--allow-empty', '-m', 'Start');
  git(repo, 'worktree', 'add', '--quiet', '-b', 'wt', worktree);
  git(repo, 'worktree', 'add', '--quiet', '-b', 'outside', outside);
  writeTranscript(id(1), [prompt('p1', null, 'In the worktree', { cwd: worktree })]);
  writeTranscript(id(2), [prompt('p1', null, 'In the outside worktree', { cwd: outside })]);
  await start();
  await stop();
  fs.rmSync(worktree, { recursive: true, force: true });
  fs.rmSync(outside, { recursive: true, force: true });
  for (const row of store.db.prepare('SELECT file, data FROM session_list').all()) {
    const data = JSON.parse(String(row.data)) as { facts: Record<string, unknown> };
    delete data.facts.copiedFrom;
    store.db.prepare('UPDATE session_list SET data = ? WHERE file = ?').run(JSON.stringify(data), String(row.file));
  }
  writeTranscript(id(3), [prompt('p1', null, 'In a worktree that went before the list saw it', { cwd: path.join(repo, '.claude', 'worktrees', 'later') })]);

  const list = await start();

  expect(byId(list, (session) => session.project?.path)).toEqual({ [id(1)]: repo, [id(2)]: repo, [id(3)]: repo });
});

test('a folder that the side store records for the Session comes first, for the Session folder and its Project', async () => {
  copyFixture('app', id(1));
  store.db.prepare('INSERT INTO session_folders (session_id, folder) VALUES (?, ?)').run(id(1), 'D:\\picked\\here');

  const list = await start();

  expect(byId(list, (session) => [session.folder, session.project?.path])).toEqual({ [id(1)]: ['D:\\picked\\here', 'D:\\picked\\here'] });
});

const reply = (uuid: string, parentUuid: string, messageId: string, extra: Line = {}): Line =>
  message(uuid, parentUuid, {
    type: 'assistant',
    message: { id: messageId, role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } },
    ...extra,
  });

test('each Session has the time of its first line, the time of its last message line, and the number of Prompts and replies on its main line', async () => {
  const file = copyFixture('cli-rewind', id(1));
  copyFixture('parallel', id(2));
  const list = await start();
  const times = () => byId(list, (session) => [session.created, session.lastActivity, session.length]);

  expect(times()).toEqual({
    [id(1)]: [Date.parse('2026-10-01T12:00:00.000Z'), Date.parse('2026-10-01T12:02:04.100Z'), 4],
    [id(2)]: [Date.parse('2026-10-11T09:00:00.000Z'), Date.parse('2026-10-11T09:01:05.000Z'), 6],
  });

  fs.appendFileSync(file, jsonl([prompt('p4', 't3', 'One more.', { timestamp: at(10) }), { type: 'last-prompt', leafUuid: 'p4' }, reply('r5', 'p4', 'msg_05', { timestamp: at(12) })]));
  await vi.waitFor(() => expect(times()[id(1)]).toEqual([Date.parse('2026-10-01T12:00:00.000Z'), Date.parse(at(12)), 6]));

  fs.appendFileSync(file, jsonl([prompt('p5', 'r1', 'Go back to the start.', { timestamp: at(20) }), { type: 'last-prompt', leafUuid: 'p5' }]));
  await vi.waitFor(() => expect(times()[id(1)]).toEqual([Date.parse('2026-10-01T12:00:00.000Z'), Date.parse(at(20)), 3]));
});

test('the list leaves out a Session whose ID the dialog run record holds, but shows a CLI run with commands only, and a dialog run that gets a Prompt joins the list', async () => {
  const dialog = copyFixture('command-only', id(1));
  copyFixture('command-only', id(2));
  store.db.prepare('INSERT INTO dialog_runs (session_id) VALUES (?)').run(id(1));
  const list = await start();
  expect(list.list().map((session) => session.sessionId)).toEqual([id(2)]);
  const events = record(list);

  fs.appendFileSync(dialog, jsonl([prompt('p1', 'out2', 'Now a real question.')]));

  await vi.waitFor(() => expect(shapes(events)).toEqual([['session-added', id(1), 'Now a real question.']]));
});

test('a Prompt that the engine server sent counts as a Prompt of a Harness Session, in line events and in full reads', async () => {
  const sentPrompts = createSentPrompts(store.db);
  for (const sessionId of [id(1), id(2)]) for (const uuid of ['s-p1', 's-p2']) sentPrompts.record(sessionId, uuid);
  const filled = copyFixture('sdk-ts', id(1));
  const list = await start({ sentPrompts });

  copyFixture('sdk-ts', id(2));
  await vi.waitFor(() => expect(byId(list, (session) => [session.name, session.length])).toEqual({ [id(1)]: ['Say hello.', 6], [id(2)]: ['Say hello.', 6] }));

  fs.appendFileSync(filled, jsonl([{ type: 'ai-title', aiTitle: 'Greetings' }]));
  await vi.waitFor(() => expect(byId(list, (session) => [session.name, session.length])[id(1)]).toEqual(['Greetings', 6]));
});

function writeLinkedSessions(): void {
  const app = { entrypoint: 'claude-desktop' };
  writeTranscript(id(1), [
    prompt('u1', null, 'Start the work.', { ...app, sessionId: id(1) }),
    reply('u2', 'u1', 'msg_u2', { ...app, sessionId: id(1) }),
    prompt('u3', 'u2', 'Go on.', { ...app, sessionId: id(1) }),
  ]);
  writeTranscript(id(2), [
    prompt('u1', null, 'Start the work.', { ...app, sessionId: id(1) }),
    reply('u2', 'u1', 'msg_u2', { ...app, sessionId: id(1) }),
    prompt('f3', 'u2', 'Try another way.', { ...app, sessionId: id(2) }),
  ]);
  writeTranscript(id(3), [prompt('c1', null, 'A side task.', { ...app, sessionId: id(3) })]);
  writeTranscript(id(5), [prompt('k1', null, 'Make a plan.', { sessionId: id(5) }), reply('k2', 'k1', 'msg_k2', { sessionId: id(5) })]);
  writeTranscript(id(4), [
    prompt('k1', null, 'Make a plan.', { sessionId: id(4), forkedFrom: { sessionId: id(5), messageUuid: 'k1' } }),
    reply('k2', 'k1', 'msg_k2', { sessionId: id(4), forkedFrom: { sessionId: id(5), messageUuid: 'k2' } }),
    prompt('k3', 'k2', 'Go on in the copy.', { sessionId: id(4) }),
  ]);
  writeRecord('local_source', { cliSessionId: id(1) });
  writeRecord('local_fork', { cliSessionId: id(2), forkedFromSessionId: 'local_source' });
  writeRecord('local_child', { cliSessionId: id(3), spawnedFrom: { sessionId: 'local_source', taskId: 'task_1' } });
}

test('the link of an app Fork comes from its record with the fork point of its copied lines, a child Session from its record, and a CLI copy from its copied lines', async () => {
  writeLinkedSessions();

  const list = await start({ appData: true });

  expect(byId(list, (session) => session.link)).toEqual({
    [id(1)]: null,
    [id(2)]: { kind: 'fork', source: id(1), forkPoint: 'u2' },
    [id(3)]: { kind: 'child', parent: id(1) },
    [id(4)]: { kind: 'fork', source: id(5), forkPoint: 'k2' },
    [id(5)]: null,
  });
  expect(list.links(id(1))).toEqual({ link: null, forks: [id(2)], children: [id(3)], chain: [id(1)], newest: id(1) });
  expect(list.links(id(4))).toEqual({ link: { kind: 'fork', source: id(5), forkPoint: 'k2' }, forks: [], children: [], chain: [id(4)], newest: id(4) });
  expect(list.links(id(5))).toEqual({ link: null, forks: [id(4)], children: [], chain: [id(5)], newest: id(5) });
});

test('a new app record links its Session while the Harness runs, and the list sends the change', async () => {
  writeTranscript(id(1), [prompt('u1', null, 'Start the work.', { entrypoint: 'claude-desktop', sessionId: id(1) })]);
  writeTranscript(id(3), [prompt('c1', null, 'A side task.', { entrypoint: 'claude-desktop', sessionId: id(3) })]);
  writeRecord('local_source', { cliSessionId: id(1) });
  const list = await start({ appData: true });
  const events = record(list);

  writeRecord('local_child', { cliSessionId: id(3), spawnedFrom: { sessionId: 'local_source' } });

  await vi.waitFor(() => expect(events).toEqual([{ type: 'session-changed', session: expect.objectContaining({ sessionId: id(3), link: { kind: 'child', parent: id(1) } }) }]));
  expect(list.links(id(1)).children).toEqual([id(3)]);
});

test('a list record of an older build that has no copy fact makes a new first fill, so that a CLI copy gets its link', async () => {
  writeLinkedSessions();
  await start();
  await stop();
  for (const row of store.db.prepare('SELECT file, data FROM session_list').all()) {
    const data = JSON.parse(String(row.data)) as { facts: Record<string, unknown> };
    delete data.facts.copiedFrom;
    store.db.prepare('UPDATE session_list SET data = ? WHERE file = ?').run(JSON.stringify(data), String(row.file));
  }

  const list = await start();

  expect(byId(list, (session) => session.link)[id(4)]).toEqual({ kind: 'fork', source: id(5), forkPoint: 'k2' });
});

function writeRewoundSession(): void {
  const app = (sessionId: string): Line => ({ entrypoint: 'claude-desktop', sessionId });
  const start = (sessionId: string): Line[] => [prompt('a1', null, 'Start the work.', app(sessionId)), reply('a2', 'a1', 'msg_a2', app(sessionId))];
  writeTranscript(id(1), [...start(id(1)), prompt('a3', 'a2', 'The first way.', app(id(1)))]);
  writeTranscript(id(2), [...start(id(2)), prompt('b3', 'a2', 'The second way.', app(id(2)))]);
  writeTranscript(id(3), [...start(id(3)), prompt('c3', 'a2', 'The third way.', app(id(3)))]);
  writeTranscript(id(4), [...start(id(2)), prompt('b3', 'a2', 'The second way.', app(id(2))), prompt('f4', 'b3', 'Fork of the second way.', app(id(4)))]);
  writeRecord('local_rewound', { cliSessionId: id(3), priorCliSessionIds: [id(1), id(2)] });
}

test('the older transcripts of an app rewind are not Sessions and not links: the chain of the Session names them, and a Fork of an older transcript links to the Session', async () => {
  writeRewoundSession();

  const list = await start({ appData: true });

  expect(list.list().map((session) => session.sessionId).sort()).toEqual([id(3), id(4)]);
  expect(byId(list, (session) => session.link)[id(4)]).toEqual({ kind: 'fork', source: id(3), forkPoint: 'b3' });
  expect(list.links(id(3))).toEqual({ link: null, forks: [id(4)], children: [], chain: [id(1), id(2), id(3)], newest: id(3) });
  expect(list.links(id(4)).chain).toEqual([id(4)]);
  expect(list.olderFiles(id(3))).toEqual([transcriptPath(id(1)), transcriptPath(id(2))]);
});

test('an older transcript of an app rewind never shows as a Session, also when the app records come after the Session list', async () => {
  writeRewoundSession();
  const lateRecords = (): { appRecords: NonNullable<SessionListOptions['appRecords']>; release(): void } => {
    const newest = new Map<string, string>();
    const listeners = new Set<(sessionIds: ReadonlySet<string>) => void>();
    let resolve = (): void => {};
    const ready = new Promise<void>((done) => {
      resolve = done;
    });
    return {
      appRecords: {
        ready,
        facts: () => null,
        newestOf: (sessionId) => newest.get(sessionId) ?? null,
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      },
      release() {
        newest.set(id(1), id(3));
        newest.set(id(2), id(3));
        for (const listener of listeners) listener(new Set([id(1), id(2)]));
        resolve();
      },
    };
  };
  const open = async (): Promise<{ list: CoreSessionList; events: SessionListEvent[]; seen: string[]; release(): void }> => {
    const watcher = watchTranscripts({ claudeFolder, db: store.db });
    const late = lateRecords();
    const list = openSessionList({ claudeFolder, db: store.db, transcripts: watcher, device: 'PC-1', appRecords: late.appRecords });
    running.push({ watcher, list });
    const events = record(list);
    const seen: string[] = [];
    const look = (): void => {
      seen.push(...list.list().map((session) => session.sessionId));
    };
    await watcher.ready;
    await vi.waitFor(() => {
      look();
      expect(store.db.prepare('SELECT COUNT(*) AS n FROM session_list').get()?.n).toBe(4);
    });
    look();
    return { list, events, seen, release: late.release };
  };

  for (const run of ['first fill', 'start from the side store']) {
    const { list, events, seen, release } = await open();
    release();
    await list.ready;

    expect([run, list.list().map((session) => session.sessionId).sort()]).toEqual([run, [id(3), id(4)]]);
    expect([run, [...seen, ...events.flatMap((event) => (event.type === 'session-removed' ? [] : [event.session.sessionId]))].filter((sessionId) => sessionId === id(1) || sessionId === id(2))]).toEqual([run, []]);
    await stop();
  }
});

test('an app record that comes after the read of a Fork of an older transcript moves the link of the Fork to the Session', async () => {
  writeRewoundSession();
  fs.rmSync(path.join(tmp, 'Local', 'Claude-Data', 'claude_test', 'claude-code-sessions', 'account-1', 'org-1', 'local_rewound.json'));
  const list = await start({ appData: true });
  expect(byId(list, (session) => session.link)[id(4)]).toEqual({ kind: 'fork', source: id(2), forkPoint: 'b3' });

  writeRecord('local_rewound', { cliSessionId: id(3), priorCliSessionIds: [id(1), id(2)] });

  await vi.waitFor(() => expect(list.list().map((session) => session.sessionId).sort()).toEqual([id(3), id(4)]));
  await vi.waitFor(() => expect(byId(list, (session) => session.link)[id(4)]).toEqual({ kind: 'fork', source: id(3), forkPoint: 'b3' }));
});

test('an app rewind while the Harness runs removes the Session of the older transcript and lists the newest transcript with the chain', async () => {
  const app = (sessionId: string): Line => ({ entrypoint: 'claude-desktop', sessionId });
  writeTranscript(id(1), [prompt('a1', null, 'Start the work.', app(id(1))), prompt('a2', 'a1', 'The first way.', app(id(1)))]);
  writeRecord('local_rewound', { cliSessionId: id(1) });
  const list = await start({ appData: true });
  const events = record(list);

  writeTranscript(id(2), [prompt('a1', null, 'Start the work.', app(id(2))), prompt('b2', 'a1', 'The second way.', app(id(2)))]);
  writeRecord('local_rewound', { cliSessionId: id(2), priorCliSessionIds: [id(1)] });

  await vi.waitFor(() => expect(list.list().map((session) => session.sessionId)).toEqual([id(2)]));
  expect(events).toContainEqual({ type: 'session-removed', sessionId: id(1) });
  expect(list.links(id(2)).chain).toEqual([id(1), id(2)]);
});

test('the Length counts the main line of the reader, also when the parallel tool results of the last leaf came back out of order', async () => {
  const file = transcriptPath(id(1));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.copyFileSync(path.join(import.meta.dirname, '..', '..', '..', 'test', 'fixtures', 'transcripts', 'reader', 'parallel-out-of-order.jsonl'), file);
  const model = await readSession(file);
  const onMain = model.lines.filter((line) => model.mainLine.includes(line.uuid));
  const expected = onMain.filter((line) => line.kind === 'prompt').length + new Set(onMain.filter((line) => line.kind === 'reply').map((line) => line.messageId ?? line.uuid)).size;

  const list = await start();

  expect(byId(list, (session) => session.length)).toEqual({ [id(1)]: expected });
});

test('the Length counts the lines before a compaction whose logical parent is not in the file', async () => {
  const file = transcriptPath(id(1));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.copyFileSync(path.join(import.meta.dirname, '..', '..', '..', 'test', 'fixtures', 'transcripts', 'reader', 'compaction-missing-parent.jsonl'), file);
  const model = await readSession(file);
  const onMain = model.lines.filter((line) => model.mainLine.includes(line.uuid));
  const expected = onMain.filter((line) => line.kind === 'prompt').length + new Set(onMain.filter((line) => line.kind === 'reply').map((line) => line.messageId ?? line.uuid)).size;

  const list = await start();

  expect(model.lines.findIndex((line) => line.kind === 'compaction')).toBeGreaterThan(0);
  expect(model.mainLine[0]).toBe(model.lines[0]?.uuid);
  expect(byId(list, (session) => session.length)).toEqual({ [id(1)]: expected });
});

test('the Length counts the lines before a message line whose parent is not in the file', async () => {
  const file = transcriptPath(id(1));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.copyFileSync(path.join(import.meta.dirname, '..', '..', '..', 'test', 'fixtures', 'transcripts', 'reader', 'synthetic-lost-parent.jsonl'), file);

  const list = await start();

  expect(byId(list, (session) => session.length)).toEqual({ [id(1)]: 6 });
});

test('an older transcript ID of an app rewind leads to its Session: links() gives the whole chain and the newest ID', async () => {
  writeRewoundSession();

  const list = await start({ appData: true });

  const whole = { link: null, forks: [id(4)], children: [], chain: [id(1), id(2), id(3)], newest: id(3) };
  expect([list.links(id(1)), list.links(id(2)), list.links(id(3))]).toEqual([whole, whole, whole]);
  expect(list.links(id(4))).toMatchObject({ chain: [id(4)], newest: id(4) });
});
