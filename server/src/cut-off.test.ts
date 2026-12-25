import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { systemTool } from '@harness/protocol/config';
import { createGrants } from './grants.ts';
import { migrations } from './migrations.ts';
import { createSentPrompts } from './sent-prompts.ts';
import { createSession, type Session } from './session.ts';
import { openSideStore, type SideStore } from './side-store.ts';
import { createTurnRecords, cutOffRule, maxCutAgeMs, type TurnRecords } from './turn-records.ts';
import { endChildren } from '../../test/helpers/end-children.ts';
import { sessionHooks } from '../../test/helpers/session-fakes.ts';

const repo = path.join(import.meta.dirname, '..', '..');
const fakeEngine = path.join(repo, 'tools', 'fake-engine.ts');

type RunRecord = { dir: string; line: Record<string, unknown>; ms?: number };

let tmp: string;
let claudeDir: string;
let store: SideStore;
let records: TurnRecords;
let children: ChildProcess[];
let sessions: Session[];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-cut-'));
  claudeDir = path.join(tmp, 'claude');
  fs.mkdirSync(claudeDir);
  fs.mkdirSync(path.join(tmp, 'project'));
  store = openSideStore(path.join(tmp, 'data'), migrations);
  records = createTurnRecords(store.db);
  children = [];
  sessions = [];
});

afterEach(async () => {
  for (const session of sessions) await session.close();
  await endChildren(children);
  store.close();
  await fs.promises.rm(tmp, { recursive: true, force: true });
});

function writeRun(extra: RunRecord[]): void {
  const lines = fs
    .readFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'), 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as RunRecord);
  const at = lines.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
  fs.writeFileSync(path.join(claudeDir, 'fake-engine-run.jsonl'), [...lines.slice(0, at), ...extra, ...lines.slice(at)].map((record) => JSON.stringify(record)).join('\n') + '\n');
}

function start(options: { resume?: string; cut?: number; onCut?: (sessionId: string) => void } = {}): Session {
  const session = createSession({
    ...sessionHooks(),
    enginePath: fakeEngine,
    cwd: path.join(tmp, 'project'),
    sentPrompts: createSentPrompts(store.db),
    grants: createGrants(store.db),
    records,
    ...options,
    spawn: (spawnOptions) => {
      const child = spawn(spawnOptions.command, spawnOptions.args, {
        cwd: spawnOptions.cwd,
        env: { Path: process.env.Path ?? process.env.PATH, SystemRoot: process.env.SystemRoot, ...spawnOptions.env, CLAUDE_CONFIG_DIR: claudeDir },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      children.push(child);
      return child;
    },
  });
  sessions.push(session);
  return session;
}

function until(session: Session, check: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    if (check()) resolve();
    session.subscribe(() => {
      if (check()) resolve();
    });
    session.onLive(() => {
      if (check()) resolve();
    });
  });
}

const toolCall = { dir: 'out', line: { type: 'assistant', parent_tool_use_id: null, message: { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_b', name: 'Bash', input: { command: 'npm run build' } }] } } };
const pause = { dir: 'pause', line: {}, ms: 3000 };
const permission: RunRecord[] = [
  { dir: 'out', line: { type: 'control_request', request_id: 'perm-1', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'git push' }, tool_use_id: 'toolu_p' } } },
  { dir: 'in', line: { type: 'control_response' } },
];

async function cutDuring(extra: RunRecord[], ready: (session: Session) => boolean): Promise<{ session: Session; cut: string[] }> {
  writeRun(extra);
  const cut: string[] = [];
  const session = start({ onCut: (sessionId) => cut.push(sessionId) });
  session.send([{ kind: 'text', text: 'Hello' }]);
  await until(session, () => ready(session));
  await new Promise((resolve) => setTimeout(resolve, 300));
  execFileSync(systemTool('taskkill.exe'), ['/PID', String(children.at(-1)?.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  await until(session, () => session.view().state === 'stopped');
  return { session, cut };
}

test('an Engine that ends during a running tool call is a cut that shows the Continue banner', async () => {
  const { session, cut } = await cutDuring([toolCall as RunRecord, pause as RunRecord], (current) => current.live()?.now !== null && current.live()?.now !== undefined);

  expect(cut).toEqual([session.id]);
  expect(records.open()).toEqual([{ sessionId: session.id, tools: { toolu_b: 'runs' }, updatedAt: expect.any(Number), cutAt: null }]);
  expect(cutOffRule(records.open(), new Set(), Date.now())).toEqual({ continue: [], banner: [{ sessionId: session.id, cutAt: expect.any(Number), told: false }] });
});

test('a turn cut while a permission prompt waits continues by itself, and so does a turn cut with no tool call', async () => {
  const waiting = await cutDuring(permission, (current) => current.view().waits.length > 0);
  expect(records.open().find((turn) => turn.sessionId === waiting.session.id)?.tools).toEqual({ toolu_p: 'waits' });

  const quiet = await cutDuring([pause as RunRecord], (current) => current.view().state === 'running');
  expect(records.open().find((turn) => turn.sessionId === quiet.session.id)?.tools).toEqual({});

  expect(cutOffRule(records.open(), new Set(), Date.now()).continue.sort()).toEqual([waiting.session.id, quiet.session.id].sort());
  expect(cutOffRule(records.open(), new Set(), Date.now() + maxCutAgeMs).continue).toEqual([]);
});

test('a turn that continues by itself starts an Engine with resume and the cut-off variables, with no Prompt, and its end clears the record', async () => {
  const { session } = await cutDuring([pause as RunRecord], (current) => current.view().state === 'running');
  fs.rmSync(path.join(claudeDir, 'fake-engine-input.jsonl'), { force: true });
  writeRun([]);

  const continued = start({ resume: session.id, cut: maxCutAgeMs });
  expect(continued.view().state).toBe('running');
  await until(continued, () => continued.view().state === 'idle');

  const starts = fs.readFileSync(path.join(claudeDir, 'fake-engine-continue.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { args: string[]; continuing: boolean; maxAge: string | null });
  expect(starts.at(-1)).toMatchObject({ continuing: true, maxAge: '3600000' });
  expect(starts.at(-1)?.args.join(' ')).toContain(`--resume=${session.id}`);
  expect(fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8')).not.toContain('"type":"user"');
  expect(records.open()).toEqual([]);
});
