import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { git, updateRefusal } from '@harness/protocol/update';

export type Run = (command: string, args: string[], cwd: string) => { ok: boolean; output: string };

const tail = (text: string): string => text.trim().split('\n').slice(-20).join('\n');

export async function runUpdate(checkout: string, run: Run): Promise<{ ok: boolean; text: string }> {
  const refusal = await updateRefusal(checkout);
  if (refusal !== null) return { ok: false, text: refusal };
  const before = (await git(checkout, ['rev-parse', 'HEAD'])).output;
  const pulled = await git(checkout, ['pull', '--ff-only', 'origin', 'master']);
  if (!pulled.ok) return { ok: false, text: `git pull failed:\n${tail(pulled.output)}` };
  const changed = (await git(checkout, ['diff', '--name-only', before, 'HEAD'])).output.split('\n');
  if (changed.includes('package-lock.json')) {
    const installed = run('npm', ['install'], checkout);
    if (!installed.ok) return { ok: false, text: `npm install failed:\n${tail(installed.output)}` };
  }
  const applied = run('npm', ['run', 'apply', '--', '--no-check'], checkout);
  return { ok: applied.ok, text: applied.ok ? tail(applied.output) : `The build or the switch failed:\n${tail(applied.output)}` };
}

if (import.meta.main) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_')));
  const result = await runUpdate(path.resolve(import.meta.dirname, '..'), (command, args, cwd) => {
    const done = spawnSync([command, ...args].join(' '), { cwd, env, shell: true, encoding: 'utf8', windowsHide: true });
    const output = `${done.stdout ?? ''}${done.stderr ?? ''}`;
    process.stdout.write(output);
    return { ok: done.status === 0, output };
  });
  process.stdout.write(`${result.text}\n`);
  process.exit(result.ok ? 0 : 1);
}
