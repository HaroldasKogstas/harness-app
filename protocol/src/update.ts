import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { systemTool } from './config.ts';
import { replaceFile } from './files.ts';

export const UpdateState = z.object({
  available: z.boolean(),
  running: z.boolean(),
  checkedAt: z.string().nullable(),
  last: z.object({ ok: z.boolean(), text: z.string(), time: z.string() }).nullable(),
});

export type UpdateState = z.infer<typeof UpdateState>;

export const noUpdate: UpdateState = { available: false, running: false, checkedAt: null, last: null };

export const updateEveryMs = 15 * 60_000;

const updateFile = (dataDir: string): string => path.join(dataDir, 'builds', 'update.json');

export function readUpdate(dataDir: string): UpdateState {
  try {
    return UpdateState.parse(JSON.parse(fs.readFileSync(updateFile(dataDir), 'utf8')));
  } catch {
    return noUpdate;
  }
}

export function writeUpdate(dataDir: string, state: UpdateState): void {
  const file = updateFile(dataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const next = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(next, JSON.stringify(state));
  replaceFile(next, file);
}

export function git(repo: string, args: string[], limitMs = 5 * 60_000): Promise<{ ok: boolean; output: string }> {
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_'))), GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
  return new Promise((resolve) => {
    let late = false;
    const child = execFile('git', args, { cwd: repo, env, encoding: 'utf8', windowsHide: true }, (error, stdout, stderr) => {
      clearTimeout(timer);
      resolve({ ok: error === null, output: late ? `git ${args[0] ?? ''} did not end in ${limitMs / 1000} s.` : `${stdout}${stderr}`.trim() });
    });
    const timer = setTimeout(() => {
      late = true;
      if (child.pid !== undefined) execFile(systemTool('taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
    }, limitMs);
  });
}

export async function updateAvailable(checkout: string, commit: string): Promise<boolean> {
  if (!(await git(checkout, ['fetch', '--quiet', 'origin'])).ok) return false;
  const count = await git(checkout, ['rev-list', '--count', `${commit}..origin/master`]);
  return count.ok && Number(count.output) > 0;
}

export async function updateRefusal(checkout: string): Promise<string | null> {
  if ((await git(checkout, ['status', '--porcelain'])).output !== '') return `The checkout ${checkout} has local changes. Commit or remove them, then update again.`;
  const branch = (await git(checkout, ['rev-parse', '--abbrev-ref', 'HEAD'])).output;
  if (branch !== 'master') return `The checkout ${checkout} is on ${branch}, not on master.`;
  const fetched = await git(checkout, ['fetch', '--quiet', 'origin']);
  if (!fetched.ok) return `git fetch failed: ${fetched.output}`;
  if (!(await git(checkout, ['merge-base', '--is-ancestor', 'HEAD', 'origin/master'])).ok) return 'master has commits that origin/master does not have, so it cannot fast-forward.';
  return null;
}
