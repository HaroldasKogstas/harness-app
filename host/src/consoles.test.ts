import { spawn } from 'node:child_process';
import { expect, test } from 'vitest';
import { createConsoleHosts } from './consoles.ts';

test('only the console host of a Terminal is ever ended: never that of the Session host, and never that of a program outside a Terminal', async () => {
  const { of: consoleHostOf } = createConsoleHosts(() => {});
  const program = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
  try {
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(consoleHostOf(process.pid)).toBeNull();
    expect(consoleHostOf(process.ppid)).toBeNull();
    expect(consoleHostOf(program.pid ?? 0)).toBeNull();
    expect(consoleHostOf(0)).toBeNull();
  } finally {
    program.kill();
  }
});
