import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { readCurrent } from '@harness/protocol/builds';
import { loadConfig, type HarnessConfig } from '@harness/protocol/config';
import { applyOrMakeCurrent } from './apply.ts';

let tmp: string;
let config: HarnessConfig;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-apply-'));
  const dataDir = path.join(tmp, 'data');
  fs.mkdirSync(path.join(dataDir, 'builds'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({ port: 47998, pipeName: `\\\\.\\pipe\\harness-test-${randomUUID()}`, claudeFolder: path.join(tmp, 'claude') }));
  fs.writeFileSync(path.join(dataDir, 'token'), 'a'.repeat(64));
  fs.writeFileSync(path.join(dataDir, 'builds', 'current.json'), JSON.stringify({ current: 1, lastGood: 1 }));
  config = loadConfig({ HARNESS_DATA_DIR: dataDir });
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('with no Session host, the build becomes the current build', async () => {
  expect(await applyOrMakeCurrent(config, 2)).toEqual({ ok: true, text: 'No Session host runs, so build 2 is the current build. Start Harness.exe to run it.' });
  expect(readCurrent(config.dataDir)).toEqual({ current: 2, lastGood: 1 });
});

test('a Session host that closes the pipe before the result leaves current.json as the Session host wrote it', async () => {
  const host = net.createServer((socket) => socket.once('data', () => setTimeout(() => socket.destroy(), 50)));
  await new Promise<void>((resolve) => host.listen(config.pipeName, resolve));
  try {
    await expect(applyOrMakeCurrent(config, 2)).rejects.toThrow('The Session host closed the pipe before it gave the result of build 2.');
    expect(readCurrent(config.dataDir)).toEqual({ current: 1, lastGood: 1 });
  } finally {
    await new Promise<void>((resolve) => host.close(() => resolve()));
  }
});
