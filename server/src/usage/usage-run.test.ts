import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { runUsage } from './usage-run.ts';

const repo = path.join(import.meta.dirname, '..', '..', '..');
const fakeEngine = path.join(repo, 'tools', 'fake-engine.ts');
const usageRun = path.join(repo, 'test', 'fixtures', 'runs', 'usage.jsonl');

let tmp: string;
let claudeDir: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-usage-run-'));
  claudeDir = path.join(tmp, 'claude');
  fs.mkdirSync(claudeDir, { recursive: true });
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

function writeRun(edit: (line: Record<string, unknown>) => Record<string, unknown> = (line) => line): void {
  const records = fs
    .readFileSync(usageRun, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as { line: Record<string, unknown> })
    .map((record) => ({ ...record, line: edit(record.line) }));
  fs.writeFileSync(path.join(claudeDir, 'fake-usage-run.jsonl'), records.map((record) => JSON.stringify(record)).join('\n') + '\n');
}

const run = () =>
  runUsage({
    enginePath: fakeEngine,
    folder: path.join(tmp, 'data', 'tmp', 'usage'),
    spawn: (options) =>
      spawn(options.command, options.args, {
        cwd: options.cwd,
        env: { Path: process.env.Path ?? process.env.PATH, SystemRoot: process.env.SystemRoot, ...options.env, CLAUDE_CONFIG_DIR: claudeDir },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      }),
  });

test('the /usage run gives one reading for each Limit row of its usage_report, in an empty folder, and it writes no transcript', async () => {
  writeRun();

  const { readings } = await run();

  expect(readings?.map((reading) => [reading.limit, reading.percent, reading.resetsAt, reading.source])).toEqual([
    ['five_hour', 47, Date.parse('2026-11-01T20:00:00.370Z'), 'usage-run'],
    ['seven_day', 22, Date.parse('2026-11-08T00:00:00.370Z'), 'usage-run'],
    ['seven_day_fable', 0, Date.parse('2026-11-08T00:00:00Z'), 'usage-run'],
  ]);
  expect(fs.readdirSync(path.join(tmp, 'data', 'tmp', 'usage'))).toEqual([]);
  expect(fs.existsSync(path.join(claudeDir, 'projects'))).toBe(false);
});

test('a /usage run with no Limit rows, as when Anthropic refuses it, gives no readings', async () => {
  writeRun((line) => (line.usage_report === undefined ? line : { ...line, usage_report: { ...(line.usage_report as object), rate_limits: null } }));

  expect((await run()).readings).toBeNull();
});

test('a /usage run that ends in an error result gives no readings, with the subtype, is_error, and the text of its result', async () => {
  writeRun((line) => {
    if (line.type === 'result') return { ...line, subtype: 'error_during_execution', is_error: true, errors: ['Invalid API key · Please run /login'] };
    const { usage_report: _report, ...rest } = line;
    return rest;
  });

  expect(await run()).toEqual({ readings: null, subtype: 'error_during_execution', isError: true, result: 'Invalid API key · Please run /login' });
});
