import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type { SpawnedProcess } from '@anthropic-ai/claude-agent-sdk/core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { defaultClaudeFolder, loadConfig, type HarnessConfig } from '@harness/protocol/config';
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
const enginePath = path.join(path.dirname(createRequire(path.join(repo, 'server', 'package.json')).resolve('@anthropic-ai/claude-agent-sdk-win32-x64/package.json')), 'claude.exe');

let tmp: string;
let project: string;
let config: HarnessConfig;
let host: Host;
let store: SideStore;

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-live-queue-'));
  project = path.join(tmp, 'project');
  const dataDir = path.join(tmp, 'data');
  fs.mkdirSync(path.join(project, '.claude'), { recursive: true });
  fs.mkdirSync(dataDir);
  fs.writeFileSync(path.join(project, '.claude', 'settings.json'), JSON.stringify({ permissions: { allow: ['Bash(sleep:*)', 'Bash(echo:*)'] } }));
  fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({ port: 47995, pipeName: `\\\\.\\pipe\\harness-live-${randomUUID()}`, claudeFolder: defaultClaudeFolder() }));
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

test('way 1: a cancel_async_message written as one whole line into the stdin of the Engine removes a queued Prompt, and the SDK ignores the reply it did not ask for', async () => {
  const spawner = hostSpawner(config.pipeName, await readToken(config.tokenFile));
  let engine: SpawnedProcess | undefined;
  const replies: string[] = [];
  const session = createSession({
    ...sessionHooks(),
    enginePath,
    cwd: project,
    launch: { model: 'haiku' },
    sentPrompts: createSentPrompts(store.db),
    grants: createGrants(store.db),
    spawn: (options, sessionId) => {
      engine = spawner(options, sessionId);
      engine.stdout.on('data', createLineSplitter((line) => line.includes('"cancel-1"') && replies.push(line)));
      return engine;
    },
  });
  session.send([{ kind: 'text', text: 'Run this Bash command and nothing else: sleep 8 && echo done' }]);
  expect(await until(session, () => session.live()?.now?.startsWith('Bash') === true)).toBe(true);

  const queued = randomUUID();
  const line = (message: Record<string, unknown>): void => void engine?.stdin.write(`${JSON.stringify(message)}\n`);
  line({ type: 'user', uuid: queued, session_id: '', parent_tool_use_id: null, priority: 'next', message: { role: 'user', content: 'Also reply with the word BANANA.' } });
  await new Promise((resolve) => setTimeout(resolve, 1000));
  line({ type: 'control_request', request_id: 'cancel-1', request: { subtype: 'cancel_async_message', message_uuid: queued } });

  const ended = await until(session, () => session.view().state !== 'running');
  const transcript = path.join(defaultClaudeFolder(), 'projects', project.replace(/[^a-zA-Z0-9]/g, '-'), `${session.id}.jsonl`);
  const banana = fs.existsSync(transcript) && fs.readFileSync(transcript, 'utf8').includes('BANANA');
  const reply = session.view().turns.at(-1)?.reply ?? '';
  process.stdout.write(`RESULT way-1 ${JSON.stringify({ ended, state: session.view().state, stopReason: session.view().stopReason, replies, bananaInTranscript: banana, reply })}\n`);
  await session.close();
  expect(ended && session.view().state).toBe('idle');
  expect(reply.includes('BANANA')).toBe(false);
});
