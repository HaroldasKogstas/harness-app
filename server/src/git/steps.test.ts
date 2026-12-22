import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { fixtureEnv, makeRepo, type FixtureRepo } from '../../../test/helpers/git-repo.ts';
import { stepScript, writeSteps, type OperationStep } from './runner.ts';

let fixture: FixtureRepo;

beforeEach(() => {
  fixture = makeRepo({ commits: 2, branches: ['feature/a'], stashes: 2 });
});

afterEach(() => fixture.dispose());

const run = (steps: OperationStep[]): { code: number | null; output: string } => {
  const dir = path.join(fixture.root, 'steps');
  writeSteps(dir, steps);
  const done = spawnSync(process.execPath, ['-e', stepScript, dir], { cwd: fixture.path, env: fixtureEnv(fixture.root), encoding: 'utf8', windowsHide: true });
  return { code: done.status, output: `${done.stdout}${done.stderr}` };
};

const stashes = (): string[] => fixture.git('stash', 'list', '--format=%H').split('\n').filter((line) => line !== '');
const file = (): string => path.join(fixture.path, 'README.md');
const around = (step: OperationStep): OperationStep[] => [{ args: ['stash', 'push', '-m', 'Harness'], stash: 'save' }, step, { args: ['stash', 'pop'], stash: 'restore' }];

test('a checkout with nothing to stash leaves the older stashes alone', () => {
  const before = stashes();
  expect(run(around({ args: ['checkout', '-q', 'feature/a'] })).code).toBe(0);
  expect(stashes()).toEqual(before);
  expect(fixture.git('status', '--porcelain')).toBe('');
});

test('a checkout that fails after the stash gives the changes back and keeps its own failure', () => {
  const before = stashes();
  fs.appendFileSync(file(), 'my change\n');
  const result = run(around({ args: ['checkout', 'no-such-branch'] }));
  expect(result.code).not.toBe(0);
  expect(result.output).toContain('no-such-branch');
  expect(stashes()).toEqual(before);
  expect(fs.readFileSync(file(), 'utf8')).toContain('my change');
});

test('a delete of a stash finds it by its ID, also when the list changed after the plan, and a stash that is gone stops', () => {
  const [newest = '', older = ''] = stashes();
  fs.appendFileSync(file(), 'later\n');
  fixture.git('stash', 'push', '-q', '-m', 'Later');
  const later = stashes()[0];
  expect(run([{ args: ['stash', 'drop', `{stash:${newest}}`] }]).code).toBe(0);
  expect(stashes()).toEqual([later, older]);
  expect(run([{ args: ['stash', 'drop', `{stash:${newest}}`] }]).output).toContain('not in the stash list');
  expect(stashes()).toEqual([later, older]);
});
