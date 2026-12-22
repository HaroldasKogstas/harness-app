import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { packagesHint } from './packages.ts';

const root = path.join(import.meta.dirname, '..');
const tsc = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');
const vitest = path.join(root, 'node_modules', 'vitest', 'vitest.mjs');
const projects = ['protocol', 'extension-api', 'host', 'server', 'ui', 'window', 'extensions', 'tools', 'test'];

const steps: Array<[string, string[]]> = [
  ...projects.map((project): [string, string[]] => [`TypeScript ${project}`, [tsc, '-p', project]]),
  ['Import rules', [path.join(root, 'tools', 'check-imports.ts')]],
  ['Style rules', [path.join(root, 'tools', 'check-style.ts')]],
  ['Process rules', [path.join(root, 'tools', 'check-processes.ts')]],
  ['Sort rules', [path.join(root, 'tools', 'check-sort.ts')]],
  ['Vitest', [vitest, 'run']],
];

export const checkEnvironment = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(env).filter(([name]) => !name.toUpperCase().startsWith('GIT_')));

if (import.meta.main) {
  const env = checkEnvironment(process.env);
  for (const [name, args] of steps) {
    process.stdout.write(`> ${name}\n`);
    if (spawnSync(process.execPath, args, { cwd: root, env, stdio: 'inherit' }).status !== 0) {
      const hint = packagesHint(root);
      process.stderr.write(`Check failed: ${name}\n${hint === null ? '' : `${hint}\n`}`);
      process.exit(1);
    }
  }
}
