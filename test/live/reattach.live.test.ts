import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { defaultClaudeFolder, loadConfig, systemTool, type HarnessConfig } from '@harness/protocol/config';
import { createLineSplitter } from '@harness/protocol/lines';
import { readToken } from '@harness/protocol/pipe-client';
import { startHost, type Host } from '../../host/src/host.ts';
import { createGrants } from '../../server/src/grants.ts';
import { hostSpawner } from '../../server/src/host-link.ts';
import { migrations } from '../../server/src/migrations.ts';
import { createSentPrompts } from '../../server/src/sent-prompts.ts';
import { createSession, type Session } from '../../server/src/session.ts';
import { openSideStore, type SideStore } from '../../server/src/side-store.ts';
import { removeScratchSessions } from '../../tools/scratch-sessions.ts';
import { sessionHooks } from '../helpers/session-fakes.ts';

const repo = path.join(import.meta.dirname, '..', '..');
const fixtures = path.join(import.meta.dirname, 'fixtures');
const enginePath = path.join(path.dirname(createRequire(path.join(repo, 'server', 'package.json')).resolve('@anthropic-ai/claude-agent-sdk-win32-x64/package.json')), 'claude.exe');
const model = 'haiku';

type DriverEvent = { event: string; now?: string | null; waits?: number; kinds?: string[]; sessionId?: string };

let tmp: string;
let project: string;
let config: HarnessConfig;
let host: Host;
let store: SideStore;

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-live-reattach-'));
  project = path.join(tmp, 'project');
  const dataDir = path.join(tmp, 'data');
  fs.mkdirSync(path.join(project, '.claude'), { recursive: true });
  fs.mkdirSync(dataDir);
  const hook = (mark: string) => [{ matcher: 'Bash', hooks: [{ type: 'command', command: `node "${path.join(fixtures, 'hook-mark.ts')}" ${mark}` }] }];
  fs.writeFileSync(
    path.join(project, '.claude', 'settings.json'),
    JSON.stringify({ permissions: { allow: ['Bash(sleep:*)', 'Bash(echo:*)', 'mcp__stub__slow_echo', 'Task', 'Agent'] }, enableAllProjectMcpServers: true, hooks: { PreToolUse: hook('pre'), PostToolUse: hook('post') } }),
  );
  fs.writeFileSync(path.join(project, '.mcp.json'), JSON.stringify({ mcpServers: { stub: { command: process.execPath, args: [path.join(fixtures, 'stub-mcp.ts')] } } }));
  fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({ port: 47997, pipeName: `\\\\.\\pipe\\harness-live-${randomUUID()}`, claudeFolder: defaultClaudeFolder() }));
  config = loadConfig({ HARNESS_DATA_DIR: dataDir });
  const started = await startHost({ config, server: null, processEnv: { ...process.env, HARNESS_DATA_DIR: dataDir } });
  if (started === 'pipe-in-use') throw new Error('pipe in use');
  host = started;
  store = openSideStore(path.join(tmp, 'store'), migrations);
});

afterAll(async () => {
  await host.close();
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  removeScratchSessions(defaultClaudeFolder(), tmp, [project]);
});

async function killDuring(prompt: string, killWhen: (event: DriverEvent) => boolean): Promise<{ sessionId: string; seen: DriverEvent[] }> {
  const child = spawn(process.execPath, [path.join(repo, 'test', 'helpers', 'driver.ts'), enginePath, project, prompt], {
    env: { ...process.env, HARNESS_DATA_DIR: config.dataDir, HARNESS_DRIVER_MODEL: model },
    stdio: ['ignore', 'pipe', 'inherit'],
    windowsHide: true,
  });
  const seen: DriverEvent[] = [];
  let sessionId = '';
  const hit = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), 120_000);
    child.stdout.on(
      'data',
      createLineSplitter((line) => {
        const event = JSON.parse(line) as DriverEvent;
        seen.push(event);
        if (event.event === 'sent') sessionId = event.sessionId ?? '';
        if (killWhen(event)) {
          clearTimeout(timer);
          resolve(true);
        }
      }),
    );
  });
  execFileSync(systemTool('taskkill.exe'), ['/PID', String(child.pid), '/F'], { stdio: 'ignore', windowsHide: true });
  await new Promise((resolve) => child.once('exit', resolve));
  if (!hit) throw new Error(`The driver never reached the kill point: ${JSON.stringify(seen.slice(-5))}`);
  return { sessionId, seen };
}

async function attach(sessionId: string): Promise<Session> {
  return createSession({
    ...sessionHooks(),
    enginePath,
    cwd: project,
    sentPrompts: createSentPrompts(store.db),
    grants: createGrants(store.db),
    spawn: hostSpawner(config.pipeName, await readToken(config.tokenFile)),
    attach: sessionId,
  });
}

function until(session: Session, check: () => boolean, ms = 180_000): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    const test = (): void => {
      if (!check()) return;
      clearTimeout(timer);
      resolve(true);
    };
    test();
    session.subscribe(test);
    session.onLive(test);
  });
}

function report(name: string, data: Record<string, unknown>): void {
  process.stdout.write(`RESULT ${name} ${JSON.stringify(data)}\n`);
}

test('a reattach during a Bash call keeps the project command hooks: the PostToolUse hook runs after the new engine server attached, and the turn ends', async () => {
  fs.rmSync(path.join(project, 'hook-marks.txt'), { force: true });
  const { sessionId } = await killDuring('Run this Bash command and nothing else: sleep 8 && echo done', (event) => event.event === 'live' && typeof event.now === 'string' && event.now.startsWith('Bash'));
  const attachedAt = Date.now();
  const session = await attach(sessionId);
  const ended = await until(session, () => session.view().state !== 'running');
  const marks = fs.existsSync(path.join(project, 'hook-marks.txt')) ? fs.readFileSync(path.join(project, 'hook-marks.txt'), 'utf8').trim().split('\n') : [];
  report('hooks', { ended, state: session.view().state, stopReason: session.view().stopReason, marks, attachedAt });
  await session.close();
  expect(ended && session.view().state).toBe('idle');
  expect(marks.some((mark) => mark.startsWith('pre'))).toBe(true);
  expect(marks.some((mark) => mark.startsWith('post') && Number(mark.split(' ')[1]) > attachedAt)).toBe(true);
});

test('a reattach during a call to a local stub MCP server gets the tool result, and the turn ends', async () => {
  const { sessionId } = await killDuring('Call the slow_echo tool of the stub MCP server with the text hi, then reply with its result.', (event) => event.event === 'live' && typeof event.now === 'string' && event.now.includes('slow_echo'));
  const session = await attach(sessionId);
  const ended = await until(session, () => session.view().state !== 'running');
  report('mcp', { ended, state: session.view().state, stopReason: session.view().stopReason, reply: session.view().turns.at(-1)?.reply });
  await session.close();
  expect(ended && session.view().state).toBe('idle');
});

test('a reattach while a Subagent runs lets the Subagent and the turn end', async () => {
  const { sessionId } = await killDuring('Use the Task tool to start one subagent. The subagent runs the Bash command "sleep 8 && echo done" and reports the output. Then reply with one word.', (event) => event.event === 'live' && typeof event.now === 'string' && /^(Task|Agent)/.test(event.now));
  const session = await attach(sessionId);
  const ended = await until(session, () => session.view().state !== 'running');
  report('subagent', { ended, state: session.view().state, stopReason: session.view().stopReason, reply: session.view().turns.at(-1)?.reply });
  await session.close();
  expect(ended && session.view().state).toBe('idle');
});
