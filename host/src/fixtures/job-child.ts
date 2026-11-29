import { spawn } from 'node:child_process';

const mb = 1024 * 1024;

function start(): Promise<string> {
  try {
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore', windowsHide: true });
    return new Promise((resolve) => {
      child.once('spawn', () => resolve('started'));
      child.once('error', (error: NodeJS.ErrnoException) => resolve(error.code ?? error.message));
    });
  } catch (error) {
    return Promise.resolve((error as NodeJS.ErrnoException).code ?? (error as Error).message);
  }
}

process.stdin.once('data', async () => {
  if (process.argv[2] === 'spawn') {
    const results: string[] = [];
    for (let n = 0; n < 3; n++) results.push(await start());
    process.stdout.write(`${JSON.stringify(results)}\n`);
    return;
  }
  const kept: Buffer[] = [];
  try {
    while (kept.length < 64) kept.push(Buffer.alloc(16 * mb));
    process.stdout.write(`${JSON.stringify({ failed: false, mb: kept.length * 16 })}\n`);
  } catch {
    process.stdout.write(`${JSON.stringify({ failed: true, mb: kept.length * 16 })}\n`);
  }
});
