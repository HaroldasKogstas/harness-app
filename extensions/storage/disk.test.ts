import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ExtensionStore, FolderSize, FolderWalk } from '@harness/extension-api';
import { createDiskUse, dayMs, dirtyMost, startDelayMs, tables, type DiskOptions, type Watch } from './disk.ts';

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'disk-use-'));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function memoryStore(): ExtensionStore {
  const db = new DatabaseSync(':memory:');
  for (const step of tables) db.exec(step);
  return {
    run: async (sql, params = []) => {
      db.prepare(sql).run(...(params as SQLInputValue[]));
    },
    all: async <T>(sql: string, params: readonly unknown[] = []) => db.prepare(sql).all(...(params as SQLInputValue[])) as T[],
  };
}

function write(file: string, bytes: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'x'.repeat(bytes));
}

function fakeWalk(walk: FolderWalk): FolderSize[] {
  const skips = new Set(walk.skips.map((dir) => dir.toLowerCase()));
  const folders = new Set(walk.folders.map((dir) => dir.toLowerCase()));
  const sizes: FolderSize[] = [];
  const visit = (dir: string, head: FolderSize | null): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    const own = entries.filter((entry) => entry.isFile()).reduce((sum, entry) => sum + fs.statSync(path.join(dir, entry.name)).size, 0);
    const into = (head === null ? skips : folders).has(dir.toLowerCase()) ? { path: dir, size: 0 } : head;
    if (into === null) sizes.push({ path: dir, size: own });
    else if (into !== head) sizes.push(into);
    if (into !== null) into.size += own;
    for (const entry of entries) if (entry.isDirectory()) visit(path.join(dir, entry.name), into);
  };
  for (const start of walk.walks) visit(start, null);
  return sizes;
}

function setup({ projects, ...options }: Partial<Omit<DiskOptions, 'projects'>> & { projects: Array<{ path: string; name: string }> }) {
  const changed = vi.fn();
  const walk = vi.fn(async (request: FolderWalk) => fakeWalk(request));
  const disk = createDiskUse({
    store: memoryStore(),
    sessions: () => [],
    sessionSize: async () => 0,
    folders: async (project) => [{ path: project, branch: null, main: true }],
    made: async () => [],
    changed,
    walk,
    pauseMs: 0,
    ...options,
    projects: () => projects,
  });
  return { disk, changed, walk };
}

test('a full walk gives each Project its folder size, a nested Project counts one time in the total, and the view shows the time of the walk', async () => {
  const outer = path.join(root, 'outer');
  const inner = path.join(outer, 'tools', 'inner');
  write(path.join(outer, 'a.txt'), 100);
  write(path.join(inner, 'b.txt'), 40);
  write(path.join(inner, 'deep', 'c.txt'), 10);
  const { disk } = setup({ projects: [{ path: outer, name: 'outer' }, { path: inner, name: 'inner' }], now: () => 5000 });

  await disk.refresh();
  const view = await disk.view();

  expect(view.projects.map((project) => [project.name, project.folderSize, project.insideOf])).toEqual([
    ['outer', 150, null],
    ['inner', 50, outer],
  ]);
  expect(view.totals.folders).toBe(150);
  expect(view.lastWalk).toBe(5000);
});

test('the folders of a Project show the main folder and each worktree with its size, branch, and maker', async () => {
  const project = path.join(root, 'repo');
  const appTree = path.join(project, '.claude', 'worktrees', 'fix-a1b2c3');
  const harnessTree = path.join(project, '.claude', 'worktrees', 'new-d4e5f6');
  const ownTree = path.join(root, 'repo-side');
  write(path.join(project, 'main.txt'), 30);
  write(path.join(appTree, 'x.txt'), 7);
  write(path.join(harnessTree, 'y.txt'), 9);
  write(path.join(ownTree, 'z.txt'), 11);
  const { disk } = setup({
    projects: [{ path: project, name: 'repo' }],
    folders: async () => [
      { path: project, branch: 'master', main: true },
      { path: appTree, branch: 'claude/fix-a1b2c3', main: false },
      { path: harnessTree, branch: 'claude/new-d4e5f6', main: false },
      { path: ownTree, branch: 'side', main: false },
    ],
    made: async () => [harnessTree],
  });

  await disk.refresh();
  const [row] = (await disk.view()).projects;

  expect(row?.folderSize).toBe(57);
  expect(row?.folders.map((folder) => [folder.path, folder.size, folder.branch, folder.maker])).toEqual([
    [project, 30, 'master', null],
    [ownTree, 11, 'side', 'you'],
    [appTree, 7, 'claude/fix-a1b2c3', 'app'],
    [harnessTree, 9, 'claude/new-d4e5f6', 'harness'],
  ]);
});

test('while a Session runs, the watcher notes the changed folders, and the turn end measures only those folders again', async () => {
  const project = path.join(root, 'live');
  write(path.join(project, 'src', 'a.txt'), 10);
  write(path.join(project, 'big', 'b.txt'), 1000);
  let notify: (file: string | null) => void = () => {};
  const watch: Watch = (_folder, onChange) => {
    notify = onChange;
    return () => {};
  };
  const { disk } = setup({ projects: [{ path: project, name: 'live' }], watch });
  await disk.refresh();
  disk.running(project, 's1', true);

  write(path.join(project, 'src', 'a.txt'), 25);
  write(path.join(project, 'src', 'new', 'n.txt'), 5);
  write(path.join(project, 'big', 'b.txt'), 2000);
  notify(path.join(project, 'src', 'a.txt'));
  notify(path.join(project, 'src', 'new'));
  const read = vi.spyOn(fs.promises, 'readdir');
  await disk.turnEnded(project);

  expect((await disk.view()).projects[0]?.folderSize).toBe(1030);
  const readDirs = read.mock.calls.map((call) => String(call[0]));
  expect(readDirs).not.toContain(path.join(project, 'big'));
  read.mockRestore();
});

test('a folder that goes away during a turn leaves the size at the turn end', async () => {
  const project = path.join(root, 'gone');
  write(path.join(project, 'keep.txt'), 10);
  write(path.join(project, 'old', 'sub', 'o.txt'), 70);
  let notify: (file: string | null) => void = () => {};
  const { disk } = setup({
    projects: [{ path: project, name: 'gone' }],
    watch: (_folder, onChange) => {
      notify = onChange;
      return () => {};
    },
  });
  await disk.refresh();
  disk.running(project, 's1', true);
  fs.rmSync(path.join(project, 'old'), { recursive: true });
  notify(path.join(project, 'old'));
  await disk.turnEnded(project);

  expect((await disk.view()).projects[0]?.folderSize).toBe(10);
});

test('a dropped watcher event walks that Project again in the background', async () => {
  const project = path.join(root, 'dropped');
  write(path.join(project, 'a.txt'), 10);
  let notify: (file: string | null) => void = () => {};
  let clock = 0;
  const { disk, walk } = setup({
    projects: [{ path: project, name: 'dropped' }],
    watch: (_folder, onChange) => {
      notify = onChange;
      return () => {};
    },
    now: () => clock,
  });
  await disk.refresh();
  disk.running(project, 's1', true);
  write(path.join(project, 'deep', 'more', 'b.txt'), 90);
  clock = startDelayMs;

  notify(null);
  await disk.idle();

  expect((await disk.view()).projects[0]?.folderSize).toBe(100);
  expect(walk.mock.calls.map(([request]) => request.background)).toEqual([false, true]);
});

function watched(): { watch: Watch; notify(file: string | null): void } {
  let listener: (file: string | null) => void = () => {};
  return {
    watch: (_folder, onChange) => {
      listener = onChange;
      return () => {};
    },
    notify: (file) => listener(file),
  };
}

test('the watcher skips file events in .git, .claude\\worktrees, and the work folders of a Unity Project, and the walk still counts those folders', async () => {
  const project = path.join(root, 'unity');
  write(path.join(project, 'ProjectSettings', 'ProjectVersion.txt'), 10);
  write(path.join(project, 'Assets', 'a.txt'), 10);
  write(path.join(project, '.git', 'lfs', 'tmp', 'copy'), 100);
  write(path.join(project, '.claude', 'worktrees', 'w', 'x.txt'), 100);
  write(path.join(project, 'Library', 'ArtifactDB'), 100);
  const { watch, notify } = watched();
  const { disk } = setup({ projects: [{ path: project, name: 'unity' }], watch });
  await disk.refresh();
  expect((await disk.view()).projects[0]?.folderSize).toBe(320);
  disk.running(project, 's1', true);

  const noise = [['.git', 'lfs', 'tmp', 'copy2'], ['.git', 'HEAD'], ['.git', 'refs', 'heads', 'main'], ['.claude', 'worktrees', 'w', 'y.txt'], ['Library', 'ArtifactDB2']];
  for (const parts of noise) {
    write(path.join(project, ...parts), 50);
    notify(path.join(project, ...parts));
  }
  write(path.join(project, 'Assets', 'b.txt'), 5);
  notify(path.join(project, 'Assets', 'b.txt'));
  const read = vi.spyOn(fs.promises, 'readdir');
  await disk.turnEnded(project);
  const readDirs = read.mock.calls.map((call) => String(call[0]));
  read.mockRestore();

  expect(readDirs.length).toBeGreaterThan(0);
  expect(readDirs.every((dir) => dir.startsWith(path.join(project, 'Assets')))).toBe(true);
  expect((await disk.view()).projects[0]?.folderSize).toBe(325);
});

test('two dropped watcher events while a walk waits cause one more walk', async () => {
  const project = path.join(root, 'twice');
  write(path.join(project, 'a.txt'), 10);
  const { watch, notify } = watched();
  const folders = vi.fn(async (folder: string) => [{ path: folder, branch: null, main: true }]);
  let clock = 0;
  const { disk } = setup({ projects: [{ path: project, name: 'twice' }], watch, folders, now: () => clock });
  await disk.refresh();
  disk.running(project, 's1', true);
  clock = startDelayMs;

  notify(null);
  notify(null);
  await disk.idle();

  expect(folders).toHaveBeenCalledTimes(2);
});

test('more changed paths than the cap in one turn give one walk at the turn end instead of a measure of each', async () => {
  const project = path.join(root, 'flood');
  write(path.join(project, 'a.txt'), 10);
  const { watch, notify } = watched();
  const folders = vi.fn(async (folder: string) => [{ path: folder, branch: null, main: true }]);
  let clock = 0;
  const { disk, walk } = setup({ projects: [{ path: project, name: 'flood' }], watch, folders, now: () => clock });
  await disk.refresh();
  disk.running(project, 's1', true);
  clock = startDelayMs;

  for (let index = 0; index <= dirtyMost; index++) notify(path.join(project, 'node_modules', `p${index}`, 'index.js'));
  write(path.join(project, 'b.txt'), 5);
  const read = vi.spyOn(fs.promises, 'readdir');
  await disk.turnEnded(project);
  const reads = read.mock.calls.length;
  read.mockRestore();

  expect(folders).toHaveBeenCalledTimes(2);
  expect(reads).toBe(0);
  expect(walk.mock.calls.at(-1)?.[0].background).toBe(true);
  expect((await disk.view()).projects[0]?.folderSize).toBe(15);
});

test('5,000 changed folders in a tree of 20,000 folders are measured with a few path operations each', async () => {
  const project = path.join(root, 'wide');
  for (let outer = 0; outer < 200; outer++) for (let inner = 0; inner < 100; inner++) fs.mkdirSync(path.join(project, `o${outer}`, `i${inner}`), { recursive: true });
  const { watch, notify } = watched();
  const { disk } = setup({ projects: [{ path: project, name: 'wide' }], watch });
  await disk.refresh();
  disk.running(project, 's1', true);
  for (let outer = 0; outer < 50; outer++) for (let inner = 0; inner < 100; inner++) notify(path.join(project, `o${outer}`, `i${inner}`));

  const resolve = vi.spyOn(path, 'resolve');
  const relative = vi.spyOn(path, 'relative');
  await disk.turnEnded(project);
  const operations = resolve.mock.calls.length + relative.mock.calls.length;
  resolve.mockRestore();
  relative.mockRestore();

  expect(operations).toBeLessThan(150_000);
}, 120_000);

test('the real folder watcher notes a change, and the turn end measures it', async () => {
  const project = path.join(root, 'real');
  write(path.join(project, 'src', 'a.txt'), 10);
  const { disk } = setup({ projects: [{ path: project, name: 'real' }] });
  await disk.refresh();
  disk.running(project, 's1', true);
  await new Promise((resolve) => setTimeout(resolve, 100));

  write(path.join(project, 'src', 'b.txt'), 20);
  await vi.waitFor(async () => {
    await disk.turnEnded(project);
    expect((await disk.view()).projects[0]?.folderSize).toBe(30);
  });
  disk.running(project, 's1', false);
});

test('a tick starts no walk before the start delay, and then the daily walk runs at low priority', async () => {
  const project = path.join(root, 'late');
  write(path.join(project, 'a.txt'), 10);
  let now = 1_000_000;
  const { disk, walk } = setup({ projects: [{ path: project, name: 'late' }], now: () => now });

  now += startDelayMs - 1000;
  await disk.tick();
  expect(walk).not.toHaveBeenCalled();

  now += 1000;
  await disk.tick();
  expect(walk.mock.calls.map(([request]) => request.background)).toEqual([true]);
  expect((await disk.view()).projects[0]?.folderSize).toBe(10);
});

test('a Refresh walks at normal priority before the start delay', async () => {
  const project = path.join(root, 'asked');
  write(path.join(project, 'a.txt'), 10);
  const { disk, walk } = setup({ projects: [{ path: project, name: 'asked' }], now: () => 1 });

  await disk.refresh();

  expect(walk.mock.calls.map(([request]) => request.background)).toEqual([false]);
  expect((await disk.view()).projects[0]?.folderSize).toBe(10);
});

test('the full walk makes no file call in the engine server', async () => {
  const project = path.join(root, 'nostat');
  write(path.join(project, 'src', 'a.txt'), 10);
  const { disk } = setup({ projects: [{ path: project, name: 'nostat' }], walk: async () => [{ path: project, size: 10 }, { path: path.join(project, 'src'), size: 20 }] });
  const stat = vi.spyOn(fs.promises, 'stat');
  const read = vi.spyOn(fs.promises, 'readdir');

  await disk.refresh();
  const calls = stat.mock.calls.length + read.mock.calls.length;
  stat.mockRestore();
  read.mockRestore();

  expect(calls).toBe(0);
  expect((await disk.view()).projects[0]?.folderSize).toBe(30);
});

test('a second due Project waits until the walk of the first ends', async () => {
  const first = path.join(root, 'first');
  const second = path.join(root, 'second');
  write(path.join(first, 'a.txt'), 10);
  write(path.join(second, 'b.txt'), 20);
  let now = 0;
  let running = 0;
  const most: number[] = [];
  const { disk } = setup({
    projects: [{ path: first, name: 'first' }, { path: second, name: 'second' }],
    now: () => now,
    walk: async (request) => {
      most.push(++running);
      await new Promise((resolve) => setTimeout(resolve, 20));
      running -= 1;
      return fakeWalk(request);
    },
  });
  now = startDelayMs;

  await disk.tick();

  expect(most).toEqual([1, 1]);
  expect((await disk.view()).projects.map((project) => project.folderSize)).toEqual([10, 20]);
});

test('a failed walk keeps the old sizes and the time of the last walk', async () => {
  const project = path.join(root, 'failed');
  write(path.join(project, 'a.txt'), 10);
  let fail = false;
  let now = 5;
  const { disk } = setup({ projects: [{ path: project, name: 'failed' }], now: () => now, walk: async (request) => (fail ? Promise.reject(new Error('killed')) : fakeWalk(request)) });
  await disk.refresh();
  write(path.join(project, 'b.txt'), 5);
  fail = true;
  now = 9;

  await disk.refresh();

  expect((await disk.view()).projects[0]).toMatchObject({ folderSize: 10, walkedAt: 5 });
});

test('the daily walk runs only when the last walk is more than 24 hours old', async () => {
  const project = path.join(root, 'daily');
  write(path.join(project, 'a.txt'), 10);
  let now = 1_000_000;
  const { disk } = setup({ projects: [{ path: project, name: 'daily' }], now: () => now });
  now += startDelayMs;

  await disk.tick();
  expect((await disk.view()).lastWalk).toBe(now);

  write(path.join(project, 'b.txt'), 5);
  now += dayMs - 1000;
  await disk.tick();
  expect((await disk.view()).projects[0]?.folderSize).toBe(10);

  now += 2000;
  await disk.tick();
  const view = await disk.view();
  expect(view.projects[0]?.folderSize).toBe(15);
  expect(view.lastWalk).toBe(now);
});

test('the Session files size of each Project updates when one Session changes', async () => {
  const project = path.join(root, 'sessions');
  fs.mkdirSync(project);
  const sizes: Record<string, number> = { s1: 100, s2: 50, s3: 7 };
  const { disk, changed } = setup({
    projects: [{ path: project, name: 'sessions' }],
    sessions: () => [
      { sessionId: 's1', project },
      { sessionId: 's2', project },
      { sessionId: 's3', project: null },
    ],
    sessionSize: async (sessionId) => sizes[sessionId] ?? 0,
  });
  await disk.view();
  await vi.waitFor(async () => expect((await disk.view()).sessionsRead).toBe(true));
  expect((await disk.view()).projects[0]?.sessionSize).toBe(150);

  sizes.s2 = 80;
  changed.mockClear();
  disk.sessionChanged('s2');
  await vi.waitFor(() => expect(changed).toHaveBeenCalled());
  const view = await disk.view();
  expect(view.projects[0]?.sessionSize).toBe(180);
  expect(view.totals.sessions).toBe(180);
});

test('the side store keeps the sizes of the last walk, so a new start shows them before a walk', async () => {
  const project = path.join(root, 'kept');
  write(path.join(project, 'a.txt'), 12);
  const store = memoryStore();
  const first = createDiskUse({ store, projects: () => [{ path: project, name: 'kept' }], sessions: () => [], sessionSize: async () => 0, folders: async () => [], made: async () => [], changed: () => {}, walk: async (request) => fakeWalk(request), now: () => 77 });
  await first.refresh();

  const second = createDiskUse({ store, projects: () => [{ path: project, name: 'kept' }], sessions: () => [], sessionSize: async () => 0, folders: async () => [], made: async () => [], changed: () => {}, walk: async (request) => fakeWalk(request) });
  const view = await second.view();

  expect(view.projects[0]?.folderSize).toBe(12);
  expect(view.projects[0]?.walkedAt).toBe(77);
  expect(view.projects[0]?.folders.map((folder) => folder.path)).toEqual([project]);
});

test('a walk after a Project folder is gone clears its row, and the totals drop', async () => {
  const gone = path.join(root, 'gone');
  write(path.join(gone, 'a.bin'), 300);
  const { disk } = setup({ projects: [{ path: gone, name: 'gone' }] });
  await disk.refresh();
  expect((await disk.view()).totals.folders).toBe(300);
  fs.rmSync(gone, { recursive: true });
  await disk.refresh();
  const view = await disk.view();
  expect(view.projects[0]?.folderSize).toBeNull();
  expect(view.totals.folders).toBe(0);
});

test('many changes of one running Session in a short time start one measure of its files', async () => {
  const project = path.join(root, 'busy');
  fs.mkdirSync(project);
  let clock = 1_000_000;
  const sessionSize = vi.fn(async () => 10);
  const { disk } = setup({ projects: [{ path: project, name: 'busy' }], sessions: () => [{ sessionId: 's1', project }], sessionSize, now: () => clock });
  await disk.view();
  await vi.waitFor(async () => expect((await disk.view()).sessionsRead).toBe(true));
  sessionSize.mockClear();
  for (let index = 0; index < 10; index++) {
    disk.sessionChanged('s1');
    clock += 100;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  expect(sessionSize).toHaveBeenCalledTimes(1);
});

test('a removed Session with a waiting measure is not measured or added again', async () => {
  const project = path.join(root, 'removed');
  fs.mkdirSync(project);
  let clock = 1_000_000;
  const sessionSize = vi.fn(async () => 10);
  const { disk } = setup({ projects: [{ path: project, name: 'removed' }], sessions: () => [{ sessionId: 's1', project }], sessionSize, now: () => clock });
  await disk.view();
  await vi.waitFor(async () => expect((await disk.view()).sessionsRead).toBe(true));
  vi.useFakeTimers();
  try {
    disk.sessionChanged('s1');
    disk.sessionChanged('s1');
    await vi.waitFor(() => expect(sessionSize).toHaveBeenCalled());
    sessionSize.mockClear();
    disk.sessionRemoved('s1');
    clock += 10 * 60 * 1000;
    await vi.runAllTimersAsync();
  } finally {
    vi.useRealTimers();
  }
  expect(sessionSize).not.toHaveBeenCalled();
});
