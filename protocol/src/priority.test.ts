import { spawn } from 'node:child_process';
import os from 'node:os';
import { expect, test } from 'vitest';
import { raisePriority } from './priority.ts';

const wait = ['-e', 'setInterval(() => {}, 1000)'];

test('a raised process goes before the programs of the agents, its own programs start with the usual priority, and a process that ended does no harm', async () => {
  const child = spawn(process.execPath, wait, { windowsHide: true, stdio: 'ignore' });
  const pid = child.pid ?? 0;
  try {
    raisePriority(pid);
    expect(os.getPriority(pid)).toBe(os.constants.priority.PRIORITY_ABOVE_NORMAL);
  } finally {
    child.kill();
  }
  const parent = spawn(process.execPath, ['--input-type=module', '-e', `import os from 'node:os'; import { spawnSync } from 'node:child_process'; os.setPriority(os.constants.priority.PRIORITY_ABOVE_NORMAL); process.stdout.write(spawnSync(process.execPath, ['-p', 'os.getPriority()'], { encoding: 'utf8', windowsHide: true }).stdout);`], { windowsHide: true });
  const said = await new Promise<string>((resolve) => {
    let text = '';
    parent.stdout.on('data', (part) => (text += String(part)));
    parent.on('close', () => resolve(text.trim()));
  });
  expect(said).toBe('0');
  await new Promise((resolve) => (child.exitCode !== null || child.signalCode !== null ? resolve(null) : child.on('close', resolve)));
  expect(() => raisePriority(pid)).not.toThrow();
});
