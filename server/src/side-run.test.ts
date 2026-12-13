import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SpawnOptions } from '@anthropic-ai/claude-agent-sdk';
import { afterEach, expect, test } from 'vitest';
import { createSideRun } from './side-run.ts';

const fakeEngine = path.join(import.meta.dirname, '..', '..', 'tools', 'fake-engine.ts');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-side-run-'));

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

test('a side run forks the Session with the Auto-compact window of the Session in its flag settings', async () => {
  const spawned: SpawnOptions[] = [];
  const run = createSideRun({
    enginePath: fakeEngine,
    claudeFolder: tmp,
    spawn: (options) => {
      spawned.push(options);
      return spawn(options.command, options.args, { cwd: options.cwd, env: { Path: process.env.Path ?? process.env.PATH, SystemRoot: process.env.SystemRoot, ...options.env, CLAUDE_CONFIG_DIR: tmp }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    },
  });

  await run({ sessionId: randomUUID(), cwd: tmp, model: null, effort: null, question: 'Which file holds the build?', history: [], signal: new AbortController().signal, compactWindow: 400_000 });

  expect(spawned[0]?.args.join(' ')).toContain(JSON.stringify({ autoCompactWindow: 400_000 }));
});
