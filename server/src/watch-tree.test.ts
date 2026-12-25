import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { watchFolder, watchTree } from './watch-tree.ts';

let root: string;

beforeEach(() => {
  root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-watch-')), 'demo');
  for (const folder of ['src/deep', 'node_modules/lib', '.claude/worktrees/one', '.claude/skills']) fs.mkdirSync(path.join(root, folder), { recursive: true });
});

afterEach(() => fs.rmSync(path.dirname(root), { recursive: true, force: true }));

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function watching() {
  const names: string[] = [];
  const ended = vi.fn();
  onTestFinished(watchTree(root, ['node_modules', '.claude\\worktrees'], (_event, name) => names.push(String(name)), ended));
  const after = async (run: () => void, wanted: string): Promise<string[]> => {
    names.length = 0;
    run();
    await vi.waitFor(() => expect(names).toContain(wanted));
    return names;
  };
  return { names, ended, after };
}

const write = (file: string): void => fs.writeFileSync(path.join(root, file), 'x');

test('the watch of a tree tells each change with its path, and nothing from a skipped folder', async () => {
  const { names, after } = watching();
  await after(() => write('a.txt'), 'a.txt');
  await after(() => write('src/deep/b.ts'), path.join('src', 'deep', 'b.ts'));
  await after(() => write('.claude/skills/c.md'), path.join('.claude', 'skills', 'c.md'));
  names.length = 0;
  write('node_modules/lib/index.js');
  write('.claude/worktrees/one/d.ts');
  await sleep(300);
  expect(names.filter((name) => name.includes('index.js') || name.includes('one'))).toEqual([]);
});

test('the watch follows a folder that comes, gets another name, goes, and comes back, also when it holds a skipped folder', async () => {
  const { names, ended, after } = watching();
  await after(() => fs.mkdirSync(path.join(root, 'lib')), 'lib');
  await after(() => write('lib/a.ts'), path.join('lib', 'a.ts'));
  await after(() => fs.renameSync(path.join(root, 'lib'), path.join(root, 'core')), 'core');
  await after(() => write('core/b.ts'), path.join('core', 'b.ts'));
  await after(() => fs.rmSync(path.join(root, 'core'), { recursive: true }), 'core');
  await after(() => fs.mkdirSync(path.join(root, 'core')), 'core');
  await after(() => write('core/c.ts'), path.join('core', 'c.ts'));
  await after(() => fs.rmSync(path.join(root, '.claude'), { recursive: true }), '.claude');
  await after(() => fs.mkdirSync(path.join(root, '.claude', 'worktrees', 'two'), { recursive: true }), '.claude');
  await after(() => write('.claude/settings.json'), path.join('.claude', 'settings.json'));
  names.length = 0;
  write('.claude/worktrees/two/e.ts');
  await sleep(300);
  expect(names.filter((name) => name.includes('two'))).toEqual([]);
  expect(ended).not.toHaveBeenCalled();
});

test('a watch ends one time when its folder is deleted, and it tells no more events: Windows repeats the last one without end', async () => {
  for (const recursive of [true, false]) {
    const folder = path.join(root, `gone-${recursive}`);
    fs.mkdirSync(folder);
    const onEvent = vi.fn();
    const ended = vi.fn();
    const stop = watchFolder(folder, recursive, onEvent, ended);
    fs.rmSync(folder, { recursive: true });
    await vi.waitFor(() => expect(ended).toHaveBeenCalled());
    await sleep(100);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(onEvent.mock.calls.length).toBeLessThan(5);
    stop();
  }
  const { names, ended } = watching();
  fs.rmSync(root, { recursive: true });
  await vi.waitFor(() => expect(ended).toHaveBeenCalled());
  names.length = 0;
  await sleep(100);
  expect(names).toEqual([]);
  expect(ended).toHaveBeenCalledTimes(1);
});
