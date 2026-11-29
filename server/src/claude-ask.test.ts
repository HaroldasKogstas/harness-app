import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { createClaudeAsk } from './claude-ask.ts';

const repo = path.join(import.meta.dirname, '..', '..');
const fakeEngine = path.join(repo, 'tools', 'fake-engine.ts');
const usageRun = path.join(repo, 'test', 'fixtures', 'runs', 'usage.jsonl');

let tmp: string;
let claudeDir: string;
let children: ChildProcess[];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-claude-ask-'));
  claudeDir = path.join(tmp, 'claude');
  fs.mkdirSync(claudeDir, { recursive: true });
  children = [];
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

function writeRun(answer: string, hold: boolean): void {
  const records = fs
    .readFileSync(usageRun, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as { dir: string; line: Record<string, unknown> })
    .flatMap((record) => (record.line.type === 'result' ? [...(hold ? [{ dir: 'hold', line: {} }] : []), { ...record, line: { ...record.line, result: answer } }] : [record]));
  fs.writeFileSync(path.join(claudeDir, 'fake-usage-run.jsonl'), records.map((record) => JSON.stringify(record)).join('\n') + '\n');
}

const claude = () =>
  createClaudeAsk({
    enginePath: fakeEngine,
    folder: path.join(tmp, 'data', 'tmp', 'claude-ask'),
    spawn: (options) => {
      const child = spawn(options.command, options.args, {
        cwd: options.cwd,
        env: { Path: process.env.Path ?? process.env.PATH, SystemRoot: process.env.SystemRoot, ...options.env, CLAUDE_CONFIG_DIR: claudeDir },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      children.push(child);
      return child;
    },
  });

test('a Claude ask runs the Engine with no Session: it gives the text of the result, and no transcript appears in the Claude folder', async () => {
  writeRun('Fix the parser\n\nThe parser read one line too many.', false);

  const answer = await claude().ask({ folder: tmp, prompt: 'Write a commit message.', input: 'diff --git a/x b/x' }).done;

  expect(answer).toEqual({ text: 'Fix the parser\n\nThe parser read one line too many.' });
  expect(fs.existsSync(path.join(claudeDir, 'projects'))).toBe(false);
  expect(fs.existsSync(path.join(claudeDir, 'fake-engine-starts.jsonl'))).toBe(false);
  const sent = fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8');
  expect(sent).toContain('diff --git a/x b/x');
});

test('Cancel stops the Claude run and its Engine process', async () => {
  writeRun('never', true);

  const run = claude().ask({ folder: tmp, prompt: 'Explain the commit.', input: 'diff' });
  await expect.poll(() => fs.existsSync(path.join(claudeDir, 'fake-engine-input.jsonl')) && fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8').includes('Explain the commit.'), { timeout: 20_000 }).toBe(true);
  run.cancel();

  expect(await run.done).toEqual({ error: 'Canceled.' });
  await expect.poll(() => children.every((child) => child.exitCode !== null || child.signalCode !== null), { timeout: 10_000 }).toBe(true);
});
