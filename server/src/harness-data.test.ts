import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { harnessDataSizes } from './harness-data.ts';

let dir: string;

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

test('each part of the Harness data gets the size of its files, and a missing part is 0', async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-data-'));
  const write = (file: string, bytes: number): void => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), 'x'.repeat(bytes));
  };
  write('side-store.db', 100);
  write('side-store.db-wal', 20);
  write('side-store-copies/side-store-1-v3.db', 5);
  write('search-index.db', 300);
  write('builds/1/ui/index.html', 40);
  write('builds/current.json', 2);
  write('engines/2.1.0/claude.exe', 70);
  write('runtime/node-26.0.0/node.exe', 60);
  write('attachments/s1/a.png', 9);
  write('logs/server.log', 11);
  write('settings.json', 1000);

  expect(await harnessDataSizes(dir)).toEqual([
    { part: 'side-store', size: 125 },
    { part: 'search-index', size: 300 },
    { part: 'builds', size: 42 },
    { part: 'copies', size: 130 },
    { part: 'terminal-output', size: 0 },
    { part: 'attachments', size: 9 },
    { part: 'logs', size: 11 },
  ]);
});
