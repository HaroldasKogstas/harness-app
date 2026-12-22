import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { dropSteps, parseStashList, renameSteps, type StashEntry } from './stash.ts';

type FixtureRepo = { git(...args: string[]): string; dispose(): void };

let fixture: FixtureRepo | null = null;

afterEach(() => {
  fixture?.dispose();
  fixture = null;
});

function makeRepo({ stashes }: { stashes: number }): FixtureRepo {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-stash-')));
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  const config = path.join(root, 'gitconfig');
  fs.writeFileSync(config, '[user]\n\tname = Fixture\n\temail = fixture@example.com\n[core]\n\tautocrlf = false\n');
  const kept = Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_'));
  const env = { ...Object.fromEntries(kept), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config, GIT_TERMINAL_PROMPT: '0' };
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8', windowsHide: true });
  git('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(repo, 'file.txt'), 'base\n');
  git('add', 'file.txt');
  git('commit', '-q', '-m', 'First commit');
  for (let index = 0; index < stashes; index++) {
    fs.writeFileSync(path.join(repo, 'file.txt'), `change ${index}\n`);
    git('stash', 'push', '-q', '-m', `Stash ${index + 1}`);
  }
  return { git, dispose: () => fs.rmSync(root, { recursive: true, force: true }) };
}

const listOf = (repo: FixtureRepo): StashEntry[] => parseStashList(repo.git('stash', 'list', '--format=%H %gs'));

const runSteps = (repo: FixtureRepo, steps: ReadonlyArray<{ args: string[] }>): void => {
  for (const step of steps) {
    const shas = listOf(repo).map((entry) => entry.sha);
    repo.git(...step.args.map((arg) => arg.replace(/^\{old-stash:(\w+)\}$/, (_, sha: string) => `refs/stash@{${shas.lastIndexOf(sha)}}`).replace(/^\{stash:(\w+)\}$/, (_, sha: string) => `stash@{${shas.indexOf(sha)}}`)));
  }
};

test('a drop of two stashes drops exactly those two and keeps the others in order', () => {
  fixture = makeRepo({ stashes: 5 });
  const before = listOf(fixture);
  const gone = [before[1]?.sha ?? '', before[3]?.sha ?? ''];
  runSteps(fixture, dropSteps(before, gone));
  expect(listOf(fixture)).toEqual(before.filter((entry) => !gone.includes(entry.sha)));
});

test('a rename changes only the message and keeps each stash and the order', () => {
  fixture = makeRepo({ stashes: 4 });
  for (const index of [0, 2, 3]) {
    const before = listOf(fixture);
    const sha = before[index]?.sha ?? '';
    runSteps(fixture, renameSteps(before, sha, `Renamed ${index}`));
    expect(listOf(fixture)).toEqual(before.map((entry, at) => (at === index ? { sha, message: `Renamed ${index}` } : entry)));
  }
});

test('a stash that is not in the list, or a list with the same stash twice, gives no steps', () => {
  const one = { sha: 'a'.repeat(40), message: 'On main: one' };
  const two = { sha: 'b'.repeat(40), message: 'On main: two' };
  expect(() => dropSteps([one], [two.sha])).toThrow(/not in the stash list/);
  expect(() => renameSteps([one, one, two], two.sha, 'x')).toThrow(/same stash twice/);
});
