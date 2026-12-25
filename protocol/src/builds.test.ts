import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { compareTextNumeric } from './list-sort.ts';
import { appendApply, applyKeepRules, changedParts, installWindowApp, pendingStage, readApplies, readCurrent, startCommand, switchWindow, windowStage, writeCurrent, writeRunning, type ApplyResult } from './builds.ts';

let dataDir: string;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-builds-'));
});

afterEach(async () => {
  await fs.promises.rm(dataDir, { recursive: true, force: true });
});

function writeBuild(number: number, versions: { node?: string; engine?: string; electron?: string } = {}): string {
  const dir = path.join(dataDir, 'builds', String(number));
  fs.mkdirSync(dir, { recursive: true });
  const info = {
    number,
    time: '2026-10-31T20:00:00.000Z',
    branch: 'master',
    commit: 'abc123',
    uncommitted: false,
    versions: { node: versions.node ?? '26.13.0', electron: versions.electron ?? '45.2.1', sdk: '0.3.316', engine: versions.engine ?? '2.1.316' },
  };
  fs.writeFileSync(path.join(dir, 'build.json'), JSON.stringify(info));
  return dir;
}

function writeCurrentJson(current: number, lastGood: number): void {
  fs.writeFileSync(path.join(dataDir, 'builds', 'current.json'), JSON.stringify({ current, lastGood }));
}

test('a part starts from the current build, on the Node copy that its build.json names', () => {
  writeBuild(3, { node: '26.1.0' });
  writeBuild(4, { node: '26.13.0' });
  writeCurrentJson(4, 3);

  expect(startCommand(dataDir, 'server')).toEqual({
    command: path.join(dataDir, 'runtime', 'node-26.13.0', 'node.exe'),
    args: [path.join(dataDir, 'builds', '4', 'server', 'main.js')],
    cwd: path.join(dataDir, 'builds', '4'),
  });
});

test('with no build, a part does not start, and the error says to run npm run build', () => {
  expect(() => startCommand(dataDir, 'host')).toThrow(/npm run build/);
});

function folders(dir: string): string[] {
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort(compareTextNumeric) : [];
}

test('the keep rules keep the last 10 builds', () => {
  for (let number = 1; number <= 12; number++) writeBuild(number);
  writeCurrentJson(12, 12);

  applyKeepRules(dataDir);

  expect(folders(path.join(dataDir, 'builds'))).toEqual(['3', '4', '5', '6', '7', '8', '9', '10', '11', '12', 'current.json']);
});

async function runIn(command: string, args: string[], cwd: string, until: 'spawn' | 'output'): Promise<() => Promise<void>> {
  const child = spawn(command, args, { cwd, stdio: ['ignore', until === 'output' ? 'pipe' : 'ignore', 'ignore'], windowsHide: true });
  await new Promise((resolve, reject) => {
    if (until === 'output') child.stdout?.once('data', resolve);
    else child.once('spawn', resolve);
    child.once('error', reject);
  });
  return async () => {
    const exited = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await exited;
  };
}

test('the keep rules keep a build that a process runs from', async () => {
  for (let number = 1; number <= 11; number++) writeBuild(number);
  writeCurrentJson(11, 11);
  const stop = await runIn(process.execPath, ['-e', "process.stdout.write('ready'); setTimeout(() => {}, 30000)"], path.join(dataDir, 'builds', '1'), 'output');
  try {
    applyKeepRules(dataDir);
  } finally {
    await stop();
  }

  expect(folders(path.join(dataDir, 'builds'))).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', 'current.json']);
});

test('the keep rules keep a build whose UI the engine server shows, which running.json names', () => {
  for (let number = 1; number <= 12; number++) writeBuild(number);
  writeCurrentJson(12, 12);
  writeRunning(dataDir, [1]);

  applyKeepRules(dataDir);

  expect(folders(path.join(dataDir, 'builds'))).toEqual(['1', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', 'current.json', 'running.json']);
});

test('the keep rules keep the build whose Admin helper runs, which admin.json names', () => {
  for (let number = 1; number <= 12; number++) writeBuild(number);
  writeCurrentJson(12, 12);
  fs.writeFileSync(path.join(dataDir, 'admin.json'), JSON.stringify({ build: 2 }));

  applyKeepRules(dataDir);

  expect(folders(path.join(dataDir, 'builds'))).toEqual(['2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', 'current.json']);
});

function writeCopy(file: string, from?: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (from === undefined) fs.writeFileSync(file, 'copy');
  else fs.copyFileSync(from, file);
}

test('the keep rules remove a Node or Engine copy that no kept build names', () => {
  writeBuild(1, { node: '25.0.0', engine: '2.1.300' });
  for (let number = 2; number <= 11; number++) writeBuild(number);
  writeCurrentJson(11, 11);
  for (const version of ['25.0.0', '26.13.0']) writeCopy(path.join(dataDir, 'runtime', `node-${version}`, 'node.exe'));
  for (const version of ['2.1.300', '2.1.316']) writeCopy(path.join(dataDir, 'engines', version, 'claude.exe'));

  applyKeepRules(dataDir);

  expect(folders(path.join(dataDir, 'runtime'))).toEqual(['node-26.13.0']);
  expect(folders(path.join(dataDir, 'engines'))).toEqual(['2.1.316']);
});

test('the keep rules keep a Node or Engine copy that a process runs from', async () => {
  writeBuild(1);
  writeCurrentJson(1, 1);
  const ping = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'PING.EXE');
  const node = path.join(dataDir, 'runtime', 'node-25.0.0', 'node.exe');
  const engine = path.join(dataDir, 'engines', '2.1.300', 'claude.exe');
  writeCopy(node, ping);
  writeCopy(engine, ping);
  const stops = [await runIn(node, ['-n', '30', '127.0.0.1'], dataDir, 'spawn'), await runIn(engine, ['-n', '30', '127.0.0.1'], dataDir, 'spawn')];
  try {
    applyKeepRules(dataDir);
  } finally {
    for (const stop of stops) await stop();
  }

  expect(fs.existsSync(node)).toBe(true);
  expect(fs.existsSync(engine)).toBe(true);
});

function writeAged(file: string, ageHours: number, folder = false): void {
  fs.mkdirSync(folder ? file : path.dirname(file), { recursive: true });
  if (!folder) fs.writeFileSync(file, 'old');
  const time = new Date(Date.now() - ageHours * 60 * 60 * 1000);
  fs.utimesSync(file, time, time);
}

test('the keep rules remove logs older than 14 days', () => {
  const logs = path.join(dataDir, 'logs');
  writeAged(path.join(logs, 'host-2026-10-16.log'), 15 * 24);
  writeAged(path.join(logs, 'engine-s1-100.log'), 15 * 24);
  writeAged(path.join(logs, 'host-2026-10-18.log'), 13 * 24);

  applyKeepRules(dataDir);

  expect(folders(logs)).toEqual(['host-2026-10-18.log']);
});

test('the keep rules remove build leftovers in tmp that are older than a day', () => {
  writeAged(path.join(dataDir, 'tmp', 'builds', 'left-by-a-stopped-build'), 25, true);
  writeAged(path.join(dataDir, 'tmp', 'builds', 'a-build-that-runs-now'), 1, true);

  applyKeepRules(dataDir);

  expect(folders(path.join(dataDir, 'tmp', 'builds'))).toEqual(['a-build-that-runs-now']);
});

test('the keep rules remove the temp file of a write that a crash cut, and no other file of the data folder', () => {
  const old = new Date(Date.now() - 48 * 60 * 60 * 1000);
  const names = ['child-list.json.123.tmp', 'settings.before-copy.json', 'notes.tmp'];
  for (const name of names) {
    fs.writeFileSync(path.join(dataDir, name), '');
    fs.utimesSync(path.join(dataDir, name), old, old);
  }
  fs.writeFileSync(path.join(dataDir, 'child-list.json.456.tmp'), '');
  applyKeepRules(dataDir);
  expect([...names, 'child-list.json.456.tmp'].filter((name) => fs.existsSync(path.join(dataDir, name)))).toEqual(['settings.before-copy.json', 'notes.tmp', 'child-list.json.456.tmp']);
});

test('the keep rules keep the current build and the last good build', () => {
  for (let number = 1; number <= 12; number++) writeBuild(number);
  writeCurrentJson(12, 1);

  applyKeepRules(dataDir);

  expect(folders(path.join(dataDir, 'builds'))).toEqual(['1', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', 'current.json']);
});

test('the keep rules skip a build folder that is gone after they list it', () => {
  for (let number = 1; number <= 3; number++) writeBuild(number);
  writeCurrentJson(3, 3);
  const gone = path.join(dataDir, 'gone');
  fs.mkdirSync(gone);
  fs.symlinkSync(gone, path.join(dataDir, 'builds', '4'), 'junction');
  fs.rmSync(gone, { recursive: true });
  writeCopy(path.join(dataDir, 'runtime', 'node-26.13.0', 'node.exe'));
  writeCopy(path.join(dataDir, 'engines', '2.1.316', 'claude.exe'));

  applyKeepRules(dataDir);

  expect(folders(path.join(dataDir, 'runtime'))).toEqual(['node-26.13.0']);
  expect(folders(path.join(dataDir, 'engines'))).toEqual(['2.1.316']);
});

test('the parts that changed between two builds decide the restart: each part folder by its files, a new Node for the engine server and the Session host, a new Engine for the engine server, and a new Electron for the window shell', () => {
  const files = { 'host/main.js': 'host', 'server/main.js': 'server', 'server/recycle-bin.exe': 'exe 1', 'window/main.js': 'window', 'ui/index.html': 'ui', 'ui/assets/a.js': 'a' };
  const write = (number: number, change: Record<string, string> = {}, versions = {}): void => {
    const dir = writeBuild(number, versions);
    for (const [name, text] of Object.entries({ ...files, ...change })) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), text);
    }
  };
  write(1);
  write(2, { 'server/recycle-bin.exe': 'exe 2' });
  write(3, { 'ui/assets/a.js': 'b' });
  write(4, { 'server/main.js': 'server 2', 'window/main.js': 'window 2' });
  write(5, {}, { node: '26.14.0' });
  write(6, {}, { engine: '2.1.400', electron: '46.0.0' });
  write(7, { 'host/main.js': 'host 2' });

  expect([2, 3, 4, 5, 6, 7].map((number) => changedParts(dataDir, 1, number))).toEqual([[], ['ui'], ['server', 'window'], ['host', 'server'], ['server', 'window'], ['host']]);
  fs.mkdirSync(windowStage(dataDir, 2), { recursive: true });
  fs.writeFileSync(path.join(windowStage(dataDir, 2), 'stamp.json'), 'new stamp');
  expect(changedParts(dataDir, 1, 2)).toEqual(['window']);
  fs.mkdirSync(path.join(dataDir, 'window'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'window', 'stamp.json'), 'new stamp');
  expect(changedParts(dataDir, 1, 2)).toEqual([]);
});

test('a stage whose stamp differs from window, which has no stamp, is a window change also when only the host changed', () => {
  for (const number of [1, 2]) {
    const dir = writeBuild(number);
    for (const part of ['host', 'server', 'ui', 'window']) {
      fs.mkdirSync(path.join(dir, part), { recursive: true });
      fs.writeFileSync(path.join(dir, part, 'main.js'), part === 'host' ? `host ${number}` : part);
    }
  }
  fs.mkdirSync(path.join(dataDir, 'window'), { recursive: true });
  fs.mkdirSync(windowStage(dataDir, 2), { recursive: true });
  fs.writeFileSync(path.join(windowStage(dataDir, 2), 'stamp.json'), 'new stamp');

  expect(changedParts(dataDir, 1, 2)).toEqual(['host', 'window']);
  expect(pendingStage(dataDir)).toBeNull();
  writeCurrentJson(2, 1);
  expect(pendingStage(dataDir)).toBe(windowStage(dataDir, 2));
});

function writeTree(dir: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
}

const tree = (dir: string): string[] => (fs.readdirSync(dir, { recursive: true, withFileTypes: true }) as fs.Dirent[]).filter((entry) => entry.isFile()).map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/')).sort();

test('a window switch to a build with a stage swaps the whole window folder for the stage, with the window app of the build, and deletes the old folder', async () => {
  writeTree(path.join(dataDir, 'builds', '2', 'window'), { 'main.js': 'window shell 2' });
  writeTree(path.join(dataDir, 'window'), { 'Harness.exe': 'old Electron', 'resources/app/main.js': 'window shell 1' });
  writeTree(windowStage(dataDir, 2), { 'Harness.exe': 'new Electron', 'Harness.ico': 'new icon', 'resources/app/main.js': 'none', 'stamp.json': 'new stamp' });

  await switchWindow(dataDir, 2);

  expect(tree(path.join(dataDir, 'window'))).toEqual(['Harness.exe', 'Harness.ico', 'resources/app/main.js', 'stamp.json']);
  expect(fs.readFileSync(path.join(dataDir, 'window', 'Harness.exe'), 'utf8')).toBe('new Electron');
  expect(fs.readFileSync(path.join(dataDir, 'window', 'resources', 'app', 'main.js'), 'utf8')).toBe('window shell 2');
  expect(fs.existsSync(windowStage(dataDir, 2))).toBe(false);
  expect(fs.readdirSync(path.join(dataDir, 'tmp', 'builds'))).toEqual([]);
});

test('a window switch with no stage replaces only the window app', async () => {
  writeTree(path.join(dataDir, 'builds', '2', 'window'), { 'main.js': 'window shell 2' });
  writeTree(path.join(dataDir, 'window'), { 'Harness.exe': 'old Electron', 'resources/app/main.js': 'window shell 1' });

  await switchWindow(dataDir, 2);

  expect(fs.readFileSync(path.join(dataDir, 'window', 'Harness.exe'), 'utf8')).toBe('old Electron');
  expect(fs.readFileSync(path.join(dataDir, 'window', 'resources', 'app', 'main.js'), 'utf8')).toBe('window shell 2');
});

test('a failed swap keeps the old window folder and the stage', async () => {
  writeTree(path.join(dataDir, 'builds', '2', 'window'), { 'main.js': 'window shell 2' });
  writeTree(path.join(dataDir, 'window'), { 'Harness.exe': 'old Electron', 'resources/app/main.js': 'window shell 1' });
  writeTree(windowStage(dataDir, 2), { 'Harness.exe': 'new Electron', 'stamp.json': 'new stamp' });
  const held = fs.openSync(path.join(windowStage(dataDir, 2), 'Harness.exe'), 'r');
  try {
    await expect(switchWindow(dataDir, 2, 300)).rejects.toThrow();
  } finally {
    fs.closeSync(held);
  }

  expect(fs.readFileSync(path.join(dataDir, 'window', 'Harness.exe'), 'utf8')).toBe('old Electron');
  expect(fs.readFileSync(path.join(dataDir, 'window', 'resources', 'app', 'main.js'), 'utf8')).toBe('window shell 1');
  expect(fs.existsSync(path.join(windowStage(dataDir, 2), 'Harness.exe'))).toBe(true);
});

const applied = (build: number, ok = true): ApplyResult => ({ build, ok, running: ok ? build : 1, parts: ['server'], error: ok ? null : 'The new build did not answer in time.', log: ok ? '' : 'tail', time: '2026-11-01T10:00:00.000Z' });

test('a window app install retries a move of the new app that Windows refuses for a moment, and keeps the old app when the move stays refused', () => {
  const build = writeBuild(2);
  fs.mkdirSync(path.join(build, 'window'));
  fs.writeFileSync(path.join(build, 'window', 'main.js'), 'new');
  const app = path.join(dataDir, 'window', 'resources', 'app');
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(path.join(app, 'main.js'), 'old');
  const rename = fs.renameSync;
  let refusals = 3;
  const refused = (from: fs.PathLike): boolean => fs.existsSync(path.join(String(from), 'main.js')) && fs.readFileSync(path.join(String(from), 'main.js'), 'utf8') !== 'old' && (refusals === Infinity || refusals-- > 0);
  const spy = vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
    if (to === app && refused(from)) throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
    rename(from, to);
  });
  try {
    installWindowApp(dataDir, build);
    expect(fs.readFileSync(path.join(app, 'main.js'), 'utf8')).toBe('new');

    fs.writeFileSync(path.join(app, 'main.js'), 'old');
    refusals = Infinity;
    expect(() => installWindowApp(dataDir, build)).toThrow('EPERM');
    expect(fs.readFileSync(path.join(app, 'main.js'), 'utf8')).toBe('old');
  } finally {
    spy.mockRestore();
  }
});

test('the apply record keeps the last 20 results, oldest first, and leaves no temp file', () => {
  fs.mkdirSync(path.join(dataDir, 'builds'), { recursive: true });
  for (let build = 1; build <= 22; build++) appendApply(dataDir, applied(build, build % 2 === 0));

  const results = readApplies(dataDir);
  expect(results.map((result) => result.build)).toEqual(Array.from({ length: 20 }, (_, index) => index + 3));
  expect(results.at(-1)).toEqual(applied(22, true));
  expect(fs.readdirSync(path.join(dataDir, 'builds'))).toEqual(['applies.json']);
});

test('a missing or broken apply record reads as no results, and a write that fails throws nothing', () => {
  expect(readApplies(dataDir)).toEqual([]);
  fs.mkdirSync(path.join(dataDir, 'builds'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'builds', 'applies.json'), '{ not json');
  expect(readApplies(dataDir)).toEqual([]);
  fs.writeFileSync(path.join(dataDir, 'builds', 'applies.json'), JSON.stringify([{ build: 'x' }, applied(4)]));
  expect(readApplies(dataDir)).toEqual([applied(4)]);

  fs.rmSync(path.join(dataDir, 'builds', 'applies.json'));
  fs.mkdirSync(path.join(dataDir, 'builds', 'applies.json'));
  expect(() => appendApply(dataDir, applied(5))).not.toThrow();
});

test('current.json is written again when Windows refuses the rename for a moment, as when another process reads the file', () => {
  fs.mkdirSync(path.join(dataDir, 'builds'), { recursive: true });
  const rename = fs.renameSync;
  let refused = 0;
  const spy = vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
    if (refused < 3) {
      refused++;
      throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
    }
    rename(from, to);
  });
  try {
    writeCurrent(dataDir, { current: 5, lastGood: 4 });
  } finally {
    spy.mockRestore();
  }
  expect(refused).toBe(3);
  expect(readCurrent(dataDir)).toEqual({ current: 5, lastGood: 4 });
});

test('a broken current.json, as after a power cut, does not lock you out: the build of the last apply runs, else the newest build', () => {
  for (const number of [4, 5, 6]) writeBuild(number);
  fs.writeFileSync(path.join(dataDir, 'builds', 'current.json'), Buffer.alloc(30));
  expect(readCurrent(dataDir)).toEqual({ current: 6, lastGood: 5 });
  appendApply(dataDir, { build: 6, ok: false, running: 5, parts: ['ui'], error: 'made-up', log: '', time: '2026-10-31T20:00:00.000Z' });
  expect(readCurrent(dataDir)).toEqual({ current: 5, lastGood: 4 });
  for (const number of [4, 5, 6]) fs.rmSync(path.join(dataDir, 'builds', String(number)), { recursive: true });
  expect(() => readCurrent(dataDir)).toThrow('current.json');
});
