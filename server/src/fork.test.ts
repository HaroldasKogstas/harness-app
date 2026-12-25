import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { ListedSession } from '@harness/protocol/sessions';
import { openCompactWindows } from './compact-windows.ts';
import { createForks, withClaudeFolder, type Forks } from './fork.ts';
import { createGrants } from './grants.ts';
import { openLaunchStore } from './launch-store.ts';
import { migrations } from './migrations.ts';
import { createNewSessions } from './new-sessions.ts';
import { createSentPrompts } from './sent-prompts.ts';
import { openSideStore, type SideStore } from './side-store.ts';
import { readSession } from './transcript/reader.ts';

const source = '5e55a0f1-0000-4000-8000-0000000000b9';
let tmp: string;
let claudeFolder: string;
let workFolder: string;
let store: SideStore;
let forks: Forks;

const at = (second: number): string => new Date(Date.UTC(2026, 9, 5, 21, 50, second)).toISOString();

function line(type: 'user' | 'assistant', uuid: string, parentUuid: string | null, second: number, text: string): Record<string, unknown> {
  const base = { isSidechain: false, entrypoint: 'cli', cwd: workFolder, version: '2.1.290', sessionId: source, type, uuid, parentUuid, timestamp: at(second) };
  return type === 'user'
    ? { ...base, message: { role: 'user', content: text }, origin: { kind: 'human' } }
    : { ...base, message: { id: `msg_${uuid}`, role: 'assistant', model: 'claude-made-up', content: [{ type: 'text', text }], stop_reason: 'end_turn' } };
}

function writeSource(lines: Array<Record<string, unknown>>): string {
  const project = path.join(claudeFolder, 'projects', workFolder.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(project, { recursive: true });
  const file = path.join(project, `${source}.jsonl`);
  fs.writeFileSync(file, lines.map((item) => JSON.stringify(item)).join('\n') + '\n');
  return file;
}

const history = (): Array<Record<string, unknown>> => [
  line('user', 'w1', null, 0, 'Start the made-up work.'),
  line('assistant', 'w2', 'w1', 1, 'Started.'),
  line('user', 'w3', 'w2', 5, 'A first made-up idea.'),
  line('assistant', 'w4', 'w3', 6, 'The first idea.'),
  line('user', 'w5', 'w2', 9, 'A second made-up idea.'),
  line('assistant', 'w6', 'w5', 10, 'The second idea.'),
];

function listed(file: string): ListedSession {
  return { sessionId: source, file, name: 'Made-up source', project: { path: workFolder, name: 'work', folderGone: false }, folder: workFolder, worktree: null, origin: 'harness', device: null, created: null, lastActivity: null, length: 6, link: null };
}

function setup(file: string, sentPrompts?: Parameters<typeof createForks>[0]['sentPrompts'], compactWindows?: Parameters<typeof createForks>[0]['compactWindows']): void {
  const sessions = { list: () => [listed(file)], get: (sessionId: string) => ({ ...listed(file.replace(source, sessionId)), sessionId }) };
  forks = createForks({
    claudeFolder,
    db: store.db,
    sessions,
    readSession: (transcript) => readSession(transcript),
    launches: openLaunchStore(store.db),
    grants: createGrants(store.db),
    newSessions: createNewSessions({ claudeFolder, scratchFolder: workFolder, sessions }),
    ...(sentPrompts === undefined ? {} : { sentPrompts }),
    ...(compactWindows === undefined ? {} : { compactWindows }),
  });
}

const forkLines = (sessionId: string): Array<Record<string, unknown>> =>
  fs
    .readFileSync(path.join(claudeFolder, 'projects', workFolder.replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`), 'utf8')
    .trim()
    .split('\n')
    .map((text) => JSON.parse(text) as Record<string, unknown>);

const copied = (sessionId: string): unknown[] => forkLines(sessionId).flatMap((item) => (item.forkedFrom === undefined ? [] : [(item.forkedFrom as { messageUuid: string }).messageUuid]));

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-fork-'));
  claudeFolder = path.join(tmp, 'claude');
  workFolder = path.join(tmp, 'work');
  fs.mkdirSync(workFolder, { recursive: true });
  store = openSideStore(path.join(tmp, 'data'), migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('a Fork at the end copies the lines up to the last finished turn, side paths too, keeps the side store link, and takes the default name', async () => {
  const file = writeSource([...history(), line('user', 'w7', 'w6', 20, 'A Prompt that runs now.')]);
  setup(file);
  const result = await forks.fork(source, { kind: 'end' });
  if (result.kind !== 'fork') throw new Error('No Fork.');
  expect(copied(result.sessionId)).toEqual(['w1', 'w2', 'w3', 'w4', 'w5', 'w6']);
  expect(forkLines(result.sessionId).at(-1)).toMatchObject({ type: 'custom-title', customTitle: 'Made-up source (fork)' });
  expect(forks.linkOf(result.sessionId)).toEqual({ source, forkPoint: 'w6', lastCopied: expect.any(String) });
  expect(forks.linkOf(result.sessionId)?.lastCopied).toBe(forkLines(result.sessionId).at(-2)?.uuid);
  expect(fs.readFileSync(file, 'utf8')).toContain('A Prompt that runs now.');
});

test('a Prompt that you sent from the Harness stays your Prompt in a Fork, in a Fork of that Fork, and in a Fork of an older build, also when it came in the middle of a Turn', async () => {
  const sdk = (item: Record<string, unknown>): Record<string, unknown> => ({ ...item, origin: undefined, entrypoint: 'sdk-ts', promptSource: 'sdk' });
  const [w1 = {}, w2 = {}, w3 = {}, w4 = {}] = history();
  const queued = { ...sdk(line('user', 'q1', 'w3', 6, '')), type: 'attachment', message: undefined, attachment: { type: 'queued_command', prompt: 'Also run the tests.', commandMode: 'prompt', source_uuid: 'sent-1' } };
  const file = writeSource([sdk(w1), w2, sdk(w3), queued, { ...w4, parentUuid: 'q1' }, sdk(line('user', 'w5', 'w4', 9, 'The Harness wrote this.')), line('assistant', 'w6', 'w5', 10, 'Yes.')]);
  const sent = createSentPrompts(store.db);
  for (const uuid of ['w1', 'w3', 'sent-1']) sent.record(source, uuid, [{ kind: 'text', text: 'Made-up parts' }]);
  setup(file, sent);
  const promptsOf = async (sessionId: string): Promise<string[]> => {
    const model = await readSession(file.replace(source, sessionId), { sentPrompts: sent.of(sessionId) });
    return model.lines.flatMap((item) => (item.kind === 'prompt' || item.kind === 'queued-prompt' ? [String(item.content)] : []));
  };
  const yours = ['Start the made-up work.', 'A first made-up idea.', 'Also run the tests.'];

  const first = await forks.fork(source, { kind: 'end' });
  if (first.kind !== 'fork') throw new Error('No Fork.');
  expect(await promptsOf(first.sessionId)).toEqual(yours);
  expect(sent.last(first.sessionId)).toBeNull();
  const second = await forks.fork(first.sessionId, { kind: 'end' });
  if (second.kind !== 'fork') throw new Error('No Fork.');
  store.db.prepare('DELETE FROM sent_prompts WHERE session_id IN (?, ?)').run(source, first.sessionId);
  expect(await promptsOf(second.sessionId)).toEqual(yours);

  for (const uuid of ['w1', 'w3', 'sent-1']) sent.record(source, uuid);
  expect(await promptsOf(first.sessionId)).toEqual(yours);
});

test('a Fork from a Prompt copies up to just before it and gives the Prompt for the Draft; a Fork from a turn end or a side path message copies up to it', async () => {
  setup(writeSource(history()));
  const fromPrompt = await forks.fork(source, { kind: 'prompt', uuid: 'w5' });
  expect(fromPrompt.kind === 'fork' && [copied(fromPrompt.sessionId), fromPrompt.draft]).toEqual([['w1', 'w2'], [{ kind: 'text', text: 'A second made-up idea.' }]]);
  const fromSide = await forks.fork(source, { kind: 'message', uuid: 'w4' });
  expect(fromSide.kind === 'fork' && copied(fromSide.sessionId)).toEqual(['w1', 'w2', 'w3', 'w4']);
  const fromTurn = await forks.fork(source, { kind: 'turn', uuid: 'w2' }, 'Made-up branch');
  expect(fromTurn.kind === 'fork' && copied(fromTurn.sessionId)).toEqual(['w1', 'w2']);
  expect(fromTurn.kind === 'fork' && forkLines(fromTurn.sessionId).at(-1)).toMatchObject({ customTitle: 'Made-up branch' });
});

test('a Fork from the first Prompt copies nothing and gives the New Session page in the same folder with that Prompt', async () => {
  setup(writeSource(history()));
  expect(await forks.fork(source, { kind: 'prompt', uuid: 'w1' })).toEqual({ kind: 'first-prompt', folder: workFolder, draft: [{ kind: 'text', text: 'Start the made-up work.' }] });
});

test('the Fork gets the launch options and grants of the source, and for a source with none it takes the model of the transcript and the defaults', async () => {
  setup(writeSource(history()));
  const launch = { cwd: workFolder, model: 'sonnet', effort: 'high' as const, permissionMode: 'acceptEdits' as const, additionalDirectories: [path.join(tmp, 'shared')], title: null };
  openLaunchStore(store.db).save(source, launch);
  const grant = { type: 'addRules' as const, rules: [{ toolName: 'Bash', ruleContent: 'git push:*' }], behavior: 'allow' as const, destination: 'session' as const };
  createGrants(store.db).add(source, [grant]);
  const result = await forks.fork(source, { kind: 'end' });
  if (result.kind !== 'fork') throw new Error('No Fork.');
  expect(openLaunchStore(store.db).get(result.sessionId)).toEqual(launch);
  expect(createGrants(store.db).of(result.sessionId)).toEqual([grant]);

  store.db.prepare('DELETE FROM session_launch').run();
  const plain = await forks.fork(source, { kind: 'end' });
  if (plain.kind !== 'fork') throw new Error('No Fork.');
  expect(openLaunchStore(store.db).get(plain.sessionId)).toMatchObject({ cwd: workFolder, model: 'claude-made-up', effort: null, permissionMode: null });
});

test('the Fork keeps the Auto-compact window of the source, so a long Session with 1M does not compact at the first Turn of its Fork', async () => {
  const compactWindows = openCompactWindows({ db: store.db, context: { reported: () => null, forget: () => {}, subscribe: () => () => {} }, global: () => 'auto', engine: () => undefined, running: () => [], held: () => false, retire: () => {}, unretire: () => {} });
  setup(writeSource(history()), undefined, compactWindows);
  compactWindows.set(source, 1_000_000);
  const result = await forks.fork(source, { kind: 'end' });
  if (result.kind !== 'fork') throw new Error('No Fork.');
  expect(compactWindows.own(result.sessionId)).toBe(1_000_000);

  compactWindows.set(source, null);
  const plain = await forks.fork(source, { kind: 'end' });
  if (plain.kind !== 'fork') throw new Error('No Fork.');
  expect(compactWindows.own(plain.sessionId)).toBeNull();
});

test('a Fork at the latest message never cuts a turn: it copies up to the last finished turn end, and a Session with no finished turn gives no Fork', async () => {
  const toolCall = { ...line('assistant', 'w7', 'w6', 20, ''), message: { id: 'msg_w7', role: 'assistant', model: 'claude-made-up', content: [{ type: 'tool_use', id: 'call-1', name: 'Bash', input: { command: 'sleep 60' } }], stop_reason: 'tool_use' } };
  setup(writeSource([...history(), line('user', 'w8', 'w6', 19, 'Run the long command.'), { ...toolCall, parentUuid: 'w8' }]));
  const latest = await forks.fork(source, { kind: 'latest' });
  expect(latest.kind === 'fork' && copied(latest.sessionId)).toEqual(['w1', 'w2', 'w3', 'w4', 'w5', 'w6']);

  setup(writeSource([line('user', 'w1', null, 0, 'Start the made-up work.'), { ...toolCall, parentUuid: 'w1' }]));
  await expect(forks.fork(source, { kind: 'end' })).rejects.toThrow('no finished Turn yet');
});

test('Fork from here on a Prompt gives the Prompt with its files when the Harness sent it', async () => {
  const parts = [{ kind: 'text' as const, text: 'A second made-up idea.' }, { kind: 'file' as const, text: '' as const, path: 'C:\work\plan.png', name: 'plan.png', mime: 'image/png', size: 10 }];
  const sent = createSentPrompts(store.db);
  sent.record(source, 'w5', parts);
  setup(writeSource(history()), sent);
  const fromPrompt = await forks.fork(source, { kind: 'prompt', uuid: 'w5' });
  expect(fromPrompt.kind === 'fork' && fromPrompt.draft).toEqual(parts);
});

test('a Fork of a Session whose folder is gone, as after a deleted worktree, runs in the folder of its Project', async () => {
  const file = writeSource(history());
  const home = path.join(tmp, 'home');
  fs.mkdirSync(home);
  fs.rmSync(workFolder, { recursive: true, force: true });
  const gone = { ...listed(file), project: { path: home, name: 'home', folderGone: false } };
  const sessions = { list: () => [gone], get: (sessionId: string) => (sessionId === source ? gone : undefined) };
  const launches = openLaunchStore(store.db);
  const folders: string[] = [];
  forks = createForks({ claudeFolder, db: store.db, sessions, readSession: (transcript) => readSession(transcript), launches, grants: createGrants(store.db), newSessions: createNewSessions({ claudeFolder, scratchFolder: tmp, sessions }), sessionFolders: { record: (_sessionId, folder) => void folders.push(folder) } });

  const result = await forks.fork(source, { kind: 'end' });

  expect(result.kind === 'fork' && launches.get(result.sessionId)?.cwd).toBe(home);
  expect(folders).toEqual([home]);
});

test('two overlapping calls with the Claude folder run one at a time, and CLAUDE_CONFIG_DIR is as it was after both', async () => {
  const before = process.env.CLAUDE_CONFIG_DIR;
  const seen: Array<string | undefined> = [];
  const slow = withClaudeFolder('D:\\first', async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    seen.push(process.env.CLAUDE_CONFIG_DIR);
  });
  const fast = withClaudeFolder('D:\\second', async () => void seen.push(process.env.CLAUDE_CONFIG_DIR));
  const failing = withClaudeFolder('D:\\third', async () => {
    throw new Error('made-up failure');
  });
  await Promise.all([slow, fast, expect(failing).rejects.toThrow('made-up failure')]);
  expect(seen).toEqual(['D:\\first', 'D:\\second']);
  expect(process.env.CLAUDE_CONFIG_DIR).toBe(before);
});
