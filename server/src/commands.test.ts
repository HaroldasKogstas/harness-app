import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { createCommandList } from './commands.ts';

test('the last command list of an Engine stays in the data folder, so the next start of the engine server knows it before an Engine runs', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-commands-'));
  try {
    expect(createCommandList(dir).all()).toEqual([]);
    createCommandList(dir).set([{ name: 'harness:overseer', description: 'Watch the agents', argumentHint: '', extra: true } as never]);
    expect(createCommandList(dir).all()).toEqual([{ name: 'harness:overseer', description: 'Watch the agents', argumentHint: '' }]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
