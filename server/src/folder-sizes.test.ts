import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { compileHelper } from '@harness/protocol/builds';
import { walkFolders, watchFolders } from './folder-sizes.ts';
import type { Command } from './registry/processes.ts';

let tmp: string;
let helper: Command;

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-folder-sizes-'));
  const exe = path.join(tmp, 'folder-sizes.exe');
  compileHelper(path.join(import.meta.dirname, 'folder-sizes.cs'), exe);
  helper = { command: exe, args: [] };
});

afterAll(async () => {
  await fs.promises.rm(tmp, { recursive: true, force: true });
});

function write(file: string, bytes: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'x'.repeat(bytes));
}

test('the walk gives the own size of each folder, one size for a skipped folder and for each worktree in it, and no size through a junction', async () => {
  const project = path.join(tmp, 'project');
  const outside = path.join(tmp, 'outside');
  const worktree = path.join(project, '.claude', 'worktrees', 'w1');
  write(path.join(project, 'a.txt'), 10);
  write(path.join(project, 'src', 'deep', 'b.txt'), 20);
  write(path.join(project, '.git', 'objects', 'pack', 'p.pack'), 30);
  write(path.join(project, '.git', 'HEAD'), 3);
  write(path.join(project, '.claude', 'settings.json'), 5);
  write(path.join(project, '.claude', 'worktrees', 'loose.txt'), 7);
  write(path.join(worktree, 'c.txt'), 40);
  write(path.join(worktree, 'node_modules', 'pkg', 'd.js'), 50);
  write(path.join(outside, 'big.bin'), 1000);
  fs.symlinkSync(outside, path.join(project, 'src', 'link'), 'junction');
  fs.symlinkSync(path.join(project, 'src'), path.join(worktree, 'loop'), 'junction');

  const sizes = await walkFolders(helper, { walks: [project], skips: [path.join(project, '.git'), path.join(project, '.claude', 'worktrees')], folders: [project, worktree], background: false });

  expect(Object.fromEntries(sizes.map((item) => [path.relative(tmp, item.path), item.size]))).toEqual({
    project: 10,
    [path.join('project', 'src')]: 0,
    [path.join('project', 'src', 'deep')]: 20,
    [path.join('project', '.git')]: 33,
    [path.join('project', '.claude')]: 5,
    [path.join('project', '.claude', 'worktrees')]: 7,
    [path.join('project', '.claude', 'worktrees', 'w1')]: 90,
  });
});

test('the walk of more than one folder gives the sizes of each, and a missing folder gives none', async () => {
  const one = path.join(tmp, 'one');
  const two = path.join(tmp, 'two');
  write(path.join(one, 'a.txt'), 4);
  write(path.join(two, 'b.txt'), 6);

  const sizes = await walkFolders(helper, { walks: [one, path.join(tmp, 'missing'), two], skips: [], folders: [], background: false });

  expect(sizes).toEqual([
    { path: one, size: 4 },
    { path: two, size: 6 },
  ]);
});

test('a background walk runs at the Idle priority class', async () => {
  const child = spawn(helper.command, ['--background'], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
  const closed = new Promise((resolve) => child.once('close', resolve));
  try {
    await vi.waitFor(() => expect(os.getPriority(child.pid)).toBe(os.constants.priority.PRIORITY_LOW));
  } finally {
    child.stdin.end();
    await closed;
  }
});

test('a walk that the helper does not finish fails', async () => {
  await expect(walkFolders({ command: process.execPath, args: ['-e', 'process.exit(3)'] }, { walks: [tmp], skips: [], folders: [], background: false })).rejects.toThrow('code 3');
});

async function told(changes: { take(): Promise<string[] | null> }, wanted: readonly string[]): Promise<string[]> {
  const seen = new Set<string>();
  await vi.waitFor(async () => {
    for (const folder of (await changes.take()) ?? []) seen.add(path.relative(tmp, folder));
    expect([...seen]).toEqual(expect.arrayContaining([...wanted]));
  }, 5000);
  return [...seen].sort();
}

test('the watch tells the folders that changed since the last question, and no folder of a skipped part', async () => {
  const project = path.join(tmp, 'live');
  write(path.join(project, 'src', 'a.txt'), 10);
  write(path.join(project, 'old', 'o.txt'), 10);
  write(path.join(project, '.git', 'HEAD'), 3);
  write(path.join(tmp, 'parts', 'deep', 'p.txt'), 10);
  const changes = watchFolders(helper, { folders: [project], skips: [path.join(project, '.git')], most: 100 });
  try {
    await changes.take();
    write(path.join(project, '.git', 'objects', 'x'), 5);
    write(path.join(project, 'src', 'a.txt'), 25);
    expect(await told(changes, [path.join('live', 'src')])).not.toContainEqual(expect.stringContaining('.git'));

    fs.rmSync(path.join(project, 'old'), { recursive: true });
    fs.renameSync(path.join(tmp, 'parts'), path.join(project, 'src', 'parts'));
    expect(await told(changes, ['live', path.join('live', 'src', 'parts')])).not.toContain(path.join('live', 'old'));
  } finally {
    changes.stop();
  }
});

test('a watch loses the changes above its cap and at the end of its folder, and then goes on', async () => {
  const kept = path.join(tmp, 'kept');
  const gone = path.join(tmp, 'removed');
  write(path.join(kept, 'a.txt'), 1);
  write(path.join(gone, 'b.txt'), 1);
  const changes = watchFolders(helper, { folders: [kept, gone], skips: [], most: 3 });
  try {
    expect(await changes.take()).toEqual([]);
    for (let index = 0; index < 5; index++) write(path.join(kept, `f${index}`, 'c.txt'), 1);
    await vi.waitFor(async () => expect(await changes.take()).toBeNull());
    await vi.waitFor(async () => expect(await changes.take()).toEqual([]));
    fs.rmSync(gone, { recursive: true });
    await vi.waitFor(async () => expect(await changes.take()).toBeNull());
    await vi.waitFor(async () => expect(await changes.take()).toEqual([]));
    write(path.join(kept, 'a.txt'), 2);
    await told(changes, ['kept']);
  } finally {
    changes.stop();
  }
  await vi.waitFor(async () => expect(await changes.take()).toBeNull());
});
