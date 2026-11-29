import { spawn } from 'node:child_process';
import path from 'node:path';
import { acquireSmokeLock } from './smoke-lock.ts';

const release = await acquireSmokeLock({ log: (line) => process.stdout.write(`${line}\n`) });
const cli = path.join(import.meta.dirname, '..', 'node_modules', '@playwright', 'test', 'cli.js');
const child = spawn(process.execPath, [cli, 'test', ...process.argv.slice(2)], { stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => child.kill(signal));
child.on('exit', (code, signal) => {
  release();
  process.exit(code ?? (signal === null ? 1 : 130));
});
