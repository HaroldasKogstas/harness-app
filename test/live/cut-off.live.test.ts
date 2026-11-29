import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { defaultClaudeFolder, loadConfig, systemTool, type HarnessConfig } from '@harness/protocol/config';
import { readToken } from '@harness/protocol/pipe-client';
import { startHost, type Host } from '../../host/src/host.ts';
import { createGrants } from '../../server/src/grants.ts';
import { hostSpawner, listEngines } from '../../server/src/host-link.ts';
import { migrations } from '../../server/src/migrations.ts';
import { createSentPrompts } from '../../server/src/sent-prompts.ts';
import { createSession, type Session } from '../../server/src/session.ts';
import { openSideStore, type SideStore } from '../../server/src/side-store.ts';
import { createTurnRecords, type TurnRecords } from '../../server/src/turn-records.ts';
import { removeScratchSessions } from '../../tools/scratch-sessions.ts';
import { sessionHooks } from '../helpers/session-fakes.ts';

const repo = path.join(import.meta.dirname, '..', '..');
const enginePath = path.join(path.dirname(createRequire(path.join(repo, 'server', 'package.json')).resolve('@anthropic-ai/claude-agent-sdk-win32-x64/package.json')), 'claude.exe');
const hourMs = 60 * 60 * 1000;

let tmp: string;
let project: string;
let config: HarnessConfig;
let host: Host;
let store: SideStore;
let records: TurnRecords;

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-live-cut-'));
  project = path.join(tmp, 'project');
  const dataDir = path.join(tmp, 'data');
  fs.mkdirSync(path.join(project, '.claude'), { recursive: true });
  fs.mkdirSync(dataDir);
  fs.writeFileSync(path.join(project, '.claude', 'settings.json'), JSON.stringify({ permissions: { allow: ['Bash(sleep:*)', 'Bash(echo:*)'] } }));
  fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({ port: 47996, pipeName: `\\\\.\\pipe\\harness-live-${randomUUID()}`, claudeFolder: defaultClaudeFolder() }));
  config = loadConfig({ HARNESS_DATA_DIR: dataDir });
  const started = await startHost({ config, server: null, processEnv: { ...process.env, HARNESS_DATA_DIR: dataDir } });
  if (started === 'pipe-in-use') throw new Error('pipe in use');
  host = started;
  store = openSideStore(path.join(tmp, 'store'), migrations);
  records = createTurnRecords(store.db);
});

afterAll(async () => {
  await host.close();
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  removeScratchSessions(defaultClaudeFolder(), tmp, [project]);
});

async function session(options: { resume?: string; cut?: number } = {}): Promise<Session> {
  return createSession({
    ...sessionHooks(),
    enginePath,
    cwd: project,
    launch: { model: 'haiku' },
    sentPrompts: createSentPrompts(store.db),
    grants: createGrants(store.db),
    records,
    spawn: hostSpawner(config.pipeName, await readToken(config.tokenFile)),
    ...options,
  });
}

function until(current: Session, check: () => boolean, ms = 180_000): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    const test = (): void => {
      if (!check()) return;
      clearTimeout(timer);
      resolve(true);
    };
    test();
    current.subscribe(test);
    current.onLive(test);
  });
}

test('a turn cut more than 1 hour ago continues by itself when the max age covers the cut', async () => {
  const first = await session();
  first.send([{ kind: 'text', text: 'Run this Bash command and nothing else: sleep 6 && echo done' }]);
  expect(await until(first, () => first.live()?.now?.startsWith('Bash') === true)).toBe(true);
  const token = await readToken(config.tokenFile);
  const engine = (await listEngines(config.pipeName, token)).find((item) => item.session === first.id);
  execFileSync(systemTool('taskkill.exe'), ['/PID', String(engine?.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  expect(await until(first, () => first.view().state === 'stopped', 30_000)).toBe(true);
  await first.close();

  const transcript = path.join(defaultClaudeFolder(), 'projects', project.replace(/[^a-zA-Z0-9]/g, '-'), `${first.id}.jsonl`);
  const old = (stamp: unknown): string => new Date(Date.parse(String(stamp)) - 2 * hourMs).toISOString();
  const lines = fs.readFileSync(transcript, 'utf8').split('\n').filter((line) => line.trim() !== '');
  const before = lines.length;
  fs.writeFileSync(transcript, lines.map((line) => {
    const parsed = JSON.parse(line) as Record<string, unknown>;
    return JSON.stringify(typeof parsed.timestamp === 'string' ? { ...parsed, timestamp: old(parsed.timestamp) } : parsed);
  }).join('\n') + '\n');
  const past = new Date(Date.now() - 2 * hourMs);
  fs.utimesSync(transcript, past, past);

  const continued = await session({ resume: first.id, cut: 3 * hourMs });
  const ended = await until(continued, () => continued.view().state !== 'running');
  const after = fs.readFileSync(transcript, 'utf8').split('\n').filter((line) => line.trim() !== '').slice(before);
  const hidden = after.some((line) => line.includes('Continue from where you left off'));
  process.stdout.write(`RESULT cut-older-than-1h ${JSON.stringify({ ended, state: continued.view().state, stopReason: continued.view().stopReason, newLines: after.length, hidden, reply: continued.view().turns.at(-1)?.reply })}\n`);
  await continued.close();
  expect(ended && continued.view().state).toBe('idle');
  expect(hidden).toBe(true);
});
