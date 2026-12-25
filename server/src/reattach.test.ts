import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { loadConfig, systemTool, type HarnessConfig } from '@harness/protocol/config';
import { createLineSplitter } from '@harness/protocol/lines';
import { readToken } from '@harness/protocol/pipe-client';
import { startHost, type Host } from '../../host/src/host.ts';
import { createGrants } from './grants.ts';
import { hostSpawner, listEngines } from './host-link.ts';
import { migrations } from './migrations.ts';
import { createSentPrompts } from './sent-prompts.ts';
import { createSession, type Session } from './session.ts';
import { openSideStore, type SideStore } from './side-store.ts';
import { sessionHooks } from '../../test/helpers/session-fakes.ts';

const repo = path.join(import.meta.dirname, '..', '..');
const fakeEngine = path.join(repo, 'tools', 'fake-engine.ts');

type RunRecord = { dir: string; line: Record<string, unknown>; ms?: number };

let tmp: string;
let config: HarnessConfig;
let host: Host | undefined;
let store: SideStore;
let driver: ChildProcess | undefined;
let session: Session | undefined;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-reattach-'));
  const dataDir = path.join(tmp, 'data');
  fs.mkdirSync(dataDir);
  fs.mkdirSync(path.join(tmp, 'project'));
  fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({ port: 47998, pipeName: `\\\\.\\pipe\\harness-test-${randomUUID()}`, claudeFolder: path.join(tmp, 'claude') }));
  config = loadConfig({ HARNESS_DATA_DIR: dataDir });
  store = openSideStore(path.join(tmp, 'store'), migrations);
});

afterEach(async () => {
  if (driver?.exitCode === null) driver.kill();
  await session?.close();
  session = undefined;
  await host?.close();
  host = undefined;
  store.close();
  await fs.promises.rm(tmp, { recursive: true, force: true });
});

const out = (line: Record<string, unknown>): RunRecord => ({ dir: 'out', line });
const request = (id: string, body: Record<string, unknown>): RunRecord[] => [out({ type: 'control_request', request_id: id, request: body }), { dir: 'in', line: { type: 'control_response' } }];

function writeRun(extra: RunRecord[]): void {
  const records = fs
    .readFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'), 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as RunRecord);
  const at = records.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
  fs.mkdirSync(config.claudeFolder, { recursive: true });
  fs.writeFileSync(path.join(config.claudeFolder, 'fake-engine-run.jsonl'), [...records.slice(0, at), ...extra, ...records.slice(at)].map((record) => JSON.stringify(record)).join('\n') + '\n');
}

const promptSent = (): boolean => fs.existsSync(path.join(config.claudeFolder, 'fake-engine-input.jsonl')) && fs.readFileSync(path.join(config.claudeFolder, 'fake-engine-input.jsonl'), 'utf8').includes('"type":"user"');

async function startAndKill(killWhen: (event: Record<string, unknown>) => boolean, engineBuffer?: number): Promise<string> {
  const started = await startHost({ config, server: null, processEnv: { ...process.env, HARNESS_DATA_DIR: config.dataDir }, engineBuffer });
  if (started === 'pipe-in-use') throw new Error('pipe in use');
  host = started;
  const child = spawn(process.execPath, [path.join(repo, 'test', 'helpers', 'driver.ts'), fakeEngine, path.join(tmp, 'project')], { env: { ...process.env, HARNESS_DATA_DIR: config.dataDir }, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  driver = child;
  let sessionId = '';
  await new Promise<void>((resolve) => {
    child.stdout?.on(
      'data',
      createLineSplitter((line) => {
        const event = JSON.parse(line) as Record<string, unknown>;
        if (event.event === 'sent') sessionId = String(event.sessionId);
        if (killWhen(event)) resolve();
      }),
    );
  });
  for (let i = 0; i < 100 && !promptSent(); i++) await new Promise((resolve) => setTimeout(resolve, 50));
  execFileSync(systemTool('taskkill.exe'), ['/PID', String(child.pid), '/F'], { stdio: 'ignore', windowsHide: true });
  await new Promise((resolve) => child.once('exit', resolve));
  return sessionId;
}

async function attach(sessionId: string, idle = false): Promise<Session> {
  const token = await readToken(config.tokenFile);
  expect((await listEngines(config.pipeName, token)).map((engine) => engine.session)).toEqual([sessionId]);
  session = createSession({ ...sessionHooks(), enginePath: fakeEngine, cwd: path.join(tmp, 'project'), sentPrompts: createSentPrompts(store.db), grants: createGrants(store.db), spawn: hostSpawner(config.pipeName, token), attach: sessionId, attachIdle: idle });
  return session;
}

function until(current: Session, check: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    if (check()) resolve();
    current.subscribe(() => {
      if (check()) resolve();
    });
  });
}

const answered = (id: string): unknown => {
  const input = fs.readFileSync(path.join(config.claudeFolder, 'fake-engine-input.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { type?: string; response?: { request_id?: string; response?: unknown } });
  return input.find((line) => line.type === 'control_response' && line.response?.request_id === id)?.response?.response;
};

test('a new engine server reattaches to an Engine that waits on a permission prompt, the prompt comes back with the same tool call ID, and the turn completes', async () => {
  writeRun(request('perm-1', { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'git push' }, tool_use_id: 'toolu_1' }));
  const sessionId = await startAndKill((event) => event.event === 'view' && event.waits === 1);

  const current = await attach(sessionId);
  await until(current, () => current.view().waits.length > 0);
  expect(current.view().waits).toEqual([{ kind: 'permission', id: 'toolu_1', tool: 'Bash', target: 'git push', input: { command: 'git push' }, reason: null }]);
  expect(current.view().state).toBe('running');
  current.answer('toolu_1', 'once');

  await until(current, () => current.view().state === 'idle');
  expect(answered('perm-1')).toMatchObject({ behavior: 'allow' });
  expect(current.live()).toBeNull();
});

test('a question comes back after a reattach, and its answer reaches the Engine', async () => {
  const questions = [{ question: 'Which file?', header: 'File', options: [{ label: 'a.ts', description: '' }, { label: 'b.ts', description: '' }], multiSelect: false }];
  writeRun(request('q-1', { subtype: 'can_use_tool', tool_name: 'AskUserQuestion', input: { questions }, tool_use_id: 'toolu_q' }));
  const sessionId = await startAndKill((event) => event.event === 'view' && event.waits === 1);

  const current = await attach(sessionId);
  await until(current, () => current.view().waits.length > 0);
  current.answer('toolu_q', { answers: { 'Which file?': 'b.ts' } });

  await until(current, () => current.view().state === 'idle');
  expect(answered('q-1')).toMatchObject({ behavior: 'allow', updatedInput: { answers: { 'Which file?': 'b.ts' } } });
});

test('an open form of an MCP server comes back after a reattach, and its answer reaches the Engine', async () => {
  writeRun(request('form-1', { subtype: 'elicitation', mcp_server_name: 'docs', message: 'Where does the page go?', requested_schema: { type: 'object', properties: { title: { type: 'string', title: 'Title' } } } }));
  const sessionId = await startAndKill((event) => event.event === 'view' && event.waits === 1);

  const current = await attach(sessionId);
  await until(current, () => current.view().waits.length > 0);
  expect(current.view().waits).toMatchObject([{ kind: 'form', id: 'form-1', server: 'docs', message: 'Where does the page go?' }]);
  current.answer('form-1', { content: { title: 'Start' } });

  await until(current, () => current.view().state === 'idle');
  expect(answered('form-1')).toMatchObject({ action: 'accept', content: { title: 'Start' } });
});

test('a running tool call and the reply go on after a reattach, and the turn ends', async () => {
  writeRun([
    out({ type: 'assistant', parent_tool_use_id: null, message: { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_b', name: 'Bash', input: { command: 'npm run build' } }] } }),
    { dir: 'pause', line: {}, ms: 1500 },
  ]);
  const sessionId = await startAndKill((event) => event.event === 'live' && event.now !== null);

  const current = await attach(sessionId);
  await until(current, () => current.view().state === 'idle');

  expect(current.view().turns.at(-1)?.reply).toBe('mpor');
  expect(current.live()).toBeNull();
});

test('a permission prompt that a full buffer dropped comes back through initialize', async () => {
  writeRun([{ dir: 'pause', line: {}, ms: 1500 }, ...request('perm-1', { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'git push' }, tool_use_id: 'toolu_1' })]);
  const sessionId = await startAndKill((event) => event.event === 'sent', 0);
  await new Promise((resolve) => setTimeout(resolve, 2500));

  const current = await attach(sessionId);
  await until(current, () => current.view().waits.length > 0);
  current.answer('toolu_1', 'once');

  await until(current, () => current.view().state === 'idle');
  expect(answered('perm-1')).toMatchObject({ behavior: 'allow' });
});

test('a reattach to an Engine with no running turn shows the Session as idle', async () => {
  writeRun([]);
  const sessionId = await startAndKill((event) => event.event === 'view' && (event as { state?: string }).state === 'idle');

  const current = await attach(sessionId, true);

  expect(current.view().state).toBe('idle');
  expect(current.live()).toBeNull();
});
