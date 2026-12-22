import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { buildFolder, readBuildInfo, readCurrent } from '@harness/protocol/builds';
import { loadConfig } from '@harness/protocol/config';
import { git, stepLine, toolFiles, updateTarget, type UpdateStep } from '@harness/protocol/update';
import { stopInsidePackage } from './app-package.ts';
import { stalePackages } from './packages.ts';

export type Run = (command: string, args: string[], cwd: string) => { ok: boolean; output: string };

const tail = (text: string): string => text.trim().split('\n').slice(-20).join('\n');

export function electronInstaller(checkout: string): string | null {
  let dir: string;
  try {
    dir = path.dirname(createRequire(path.join(checkout, 'window', 'package.json')).resolve('electron/package.json'));
  } catch {
    return null;
  }
  const wanted = (JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as { version: string }).version;
  const versionFile = path.join(dir, 'dist', 'version');
  const have = fs.existsSync(versionFile) ? fs.readFileSync(versionFile, 'utf8').trim() : null;
  return fs.existsSync(path.join(dir, 'dist', 'electron.exe')) && have === wanted ? null : path.relative(checkout, path.join(dir, 'install.js')).replaceAll('\\', '/');
}

export async function runUpdate(checkout: string, run: Run, step: (step: UpdateStep) => void = () => {}, built: string | null = null): Promise<{ ok: boolean; text: string }> {
  step('fetch');
  const target = await updateTarget(checkout);
  if (!target.ok) return { ok: false, text: target.text };
  const restore = (): Promise<unknown> => git(checkout, ['checkout', 'HEAD', '--', ...toolFiles]);
  await restore();
  const before = (await git(checkout, ['rev-parse', 'HEAD'])).output;
  const moved = await git(checkout, ['merge', '--ff-only', target.target]);
  if (!moved.ok) return { ok: false, text: `git could not update the files:\n${tail(moved.output)}` };
  const lockChanged = async (from: string): Promise<boolean> => (await git(checkout, ['diff', '--name-only', from, 'HEAD'])).output.split('\n').includes('package-lock.json');
  if ((await lockChanged(before)) || (built !== null && (await lockChanged(built))) || stalePackages(checkout).length > 0) {
    step('packages');
    const installed = run('npm', ['install'], checkout);
    if (!installed.ok) return { ok: false, text: `npm install failed:\n${tail(installed.output)}` };
    await restore();
  }
  const installer = electronInstaller(checkout);
  if (installer !== null) {
    step('packages');
    const installed = run('node', [installer], checkout);
    if (!installed.ok) return { ok: false, text: `The Electron download failed:\n${tail(installed.output)}` };
  }
  step('build');
  const applied = run('npm', ['run', 'apply', '--', '--no-check'], checkout);
  return { ok: applied.ok, text: applied.ok ? tail(applied.output) : `The build or the switch failed:\n${tail(applied.output)}` };
}

if (import.meta.main) {
  stopInsidePackage('update');
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_')));
  const run: Run = (command, args, cwd) => {
    const done = spawnSync([command, ...args].join(' '), { cwd, env, shell: true, encoding: 'utf8', windowsHide: true });
    const output = `${done.stdout ?? ''}${done.stderr ?? ''}`;
    process.stdout.write(output);
    return { ok: done.status === 0, output };
  };
  const built = ((): string | null => {
    try {
      const { dataDir } = loadConfig(process.env);
      const current = readCurrent(dataDir);
      return current === null ? null : readBuildInfo(buildFolder(dataDir, current.current)).commit;
    } catch {
      return null;
    }
  })();
  const result = await runUpdate(path.resolve(import.meta.dirname, '..'), run, (step) => process.stdout.write(`${stepLine(step)}\n`), built);
  process.stdout.write(`${result.text}\n`);
  process.exit(result.ok ? 0 : 1);
}
