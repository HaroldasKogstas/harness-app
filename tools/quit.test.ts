import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { HarnessConfig } from '@harness/protocol/config';
import { quitHost } from './quit.ts';

let dir: string;
let server: net.Server;
const sockets = new Set<net.Socket>();

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-quit-'));
});

afterEach(async () => {
  for (const socket of sockets) socket.destroy();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a Session host that never closes the pipe holds the quit only until the time limit, and the quit says so', async () => {
  const pipeName = `\\\\.\\pipe\\harness-quit-test-${randomUUID()}`;
  const tokenFile = path.join(dir, 'token');
  fs.writeFileSync(tokenFile, 'a'.repeat(64));
  server = net.createServer((socket) => void sockets.add(socket));
  await new Promise<void>((resolve) => server.listen(pipeName, () => resolve()));
  const lines: string[] = [];

  const started = Date.now();
  const result = await quitHost({ pipeName, tokenFile } as HarnessConfig, { limitMs: 300, log: (line) => lines.push(line) });

  expect(result).toBe('timeout');
  expect(Date.now() - started).toBeLessThan(5000);
  expect(lines).toEqual([expect.stringContaining('did not stop')]);
});
