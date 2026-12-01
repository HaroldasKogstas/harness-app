import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import * as ResEdit from 'resedit';
import { iconPixels } from '../window/src/tray-icon.ts';
import { harnessIco } from './harness-icon.ts';
import { buildNumbers, builtInSounds, explorerHelper, folderSizeHelper, gitHelper, processHelper, recycleBinHelper, systemStatsHelper } from '@harness/protocol/builds';
import { bundlePart, copyNodePty, extensionList, installWindow, makeBuild, writeParts, type BuildSource } from './build.ts';

let tmp: string;
let dataDir: string;
let repo: string;

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_'))),
    windowsHide: true,
  }).trim();
}

function readJson(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-build-'));
  dataDir = path.join(tmp, 'data');
  repo = path.join(tmp, 'repo');
  fs.mkdirSync(repo);
  git(repo, 'init', '-b', 'master');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'a');
  git(repo, 'add', '.');
  git(repo, 'commit', '-m', 'First');
  fs.writeFileSync(path.join(tmp, 'node.exe'), 'node 26.13.0');
  fs.writeFileSync(path.join(tmp, 'claude.exe'), 'engine 2.1.316');
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const parts = { 'host/main.js': 'host code', 'window/main.js': 'window shell' };
const versions = { node: '26.13.0', electron: '45.2.1', sdk: '0.3.316', engine: '2.1.316' };

function source(overrides: Partial<BuildSource> = {}): BuildSource {
  return {
    repo,
    versions,
    nodeExe: path.join(tmp, 'node.exe'),
    engineExe: path.join(tmp, 'claude.exe'),
    electronDist: fakeElectron('45.2.1'),
    writeParts: async (dir) => writeFiles(dir, parts),
    ...overrides,
  };
}

test('the first build is builds\\1 with the parts and build.json with its source checkout, and current.json names it', async () => {
  const commit = git(repo, 'rev-parse', 'HEAD');

  expect(await makeBuild(dataDir, source())).toEqual({ number: 1, installed: true });

  const dir = path.join(dataDir, 'builds', '1');
  expect(fs.readFileSync(path.join(dir, 'host', 'main.js'), 'utf8')).toBe('host code');
  expect(readJson(path.join(dir, 'build.json'))).toEqual({
    number: 1,
    time: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
    branch: 'master',
    commit,
    uncommitted: false,
    source: repo,
    versions: { node: '26.13.0', electron: '45.2.1', sdk: '0.3.316', engine: '2.1.316' },
  });
  expect(readJson(path.join(dataDir, 'builds', 'current.json'))).toEqual({ current: 1, lastGood: 1 });
});

test('each build takes the next number, never changes an earlier build, and keeps the build before it as the last good build', async () => {
  await makeBuild(dataDir, source());
  const first = path.join(dataDir, 'builds', '1');
  const firstInfo = fs.readFileSync(path.join(first, 'build.json'), 'utf8');

  const second = await makeBuild(dataDir, source({ writeParts: async (dir) => writeFiles(dir, { ...parts, 'second.js': 'second' }) }));

  expect(second.number).toBe(2);
  expect(fs.readdirSync(first).sort()).toEqual(['build.json', 'host', 'package.json', 'window']);
  expect(fs.readFileSync(path.join(first, 'build.json'), 'utf8')).toBe(firstInfo);
  expect(readJson(path.join(dataDir, 'builds', 'current.json'))).toEqual({ current: 2, lastGood: 1 });
});

test('a worktree on another branch can build, and build.json flags its uncommitted changes', async () => {
  const worktree = path.join(tmp, 'worktree');
  git(repo, 'worktree', 'add', '-b', 'feature/numbered-builds', worktree);
  fs.writeFileSync(path.join(worktree, 'new.txt'), 'not committed');
  const commit = git(worktree, 'rev-parse', 'HEAD');

  await makeBuild(dataDir, source({ repo: worktree }));

  expect(readJson(path.join(dataDir, 'builds', '1', 'build.json'))).toMatchObject({ branch: 'feature/numbered-builds', commit, uncommitted: true });
});

test('a build in a git hook, where GIT_DIR names another repo, records its own repo', async () => {
  const other = path.join(tmp, 'other');
  fs.mkdirSync(other);
  git(other, 'init', '-b', 'other-branch');
  git(other, 'commit', '--allow-empty', '-m', 'Other');
  const commit = git(repo, 'rev-parse', 'HEAD');
  process.env.GIT_DIR = path.join(other, '.git');
  try {
    await makeBuild(dataDir, source());
  } finally {
    delete process.env.GIT_DIR;
  }

  expect(readJson(path.join(dataDir, 'builds', '1', 'build.json'))).toMatchObject({ branch: 'master', commit, uncommitted: false });
});

test('the build copies node.exe and claude.exe into runtime and engines when their folders are missing', async () => {
  await makeBuild(dataDir, source());

  expect(fs.readFileSync(path.join(dataDir, 'runtime', 'node-26.13.0', 'node.exe'), 'utf8')).toBe('node 26.13.0');
  expect(fs.readFileSync(path.join(dataDir, 'engines', '2.1.316', 'claude.exe'), 'utf8')).toBe('engine 2.1.316');
});

test('the build keeps a Node or Engine copy that is already there', async () => {
  for (const file of [path.join(dataDir, 'runtime', 'node-26.13.0', 'node.exe'), path.join(dataDir, 'engines', '2.1.316', 'claude.exe')]) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'the first copy');
  }

  await makeBuild(dataDir, source());

  expect(fs.readFileSync(path.join(dataDir, 'runtime', 'node-26.13.0', 'node.exe'), 'utf8')).toBe('the first copy');
  expect(fs.readFileSync(path.join(dataDir, 'engines', '2.1.316', 'claude.exe'), 'utf8')).toBe('the first copy');
});

test('a part of a build runs as an ES module also under a package.json that says commonjs', async () => {
  fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ type: 'commonjs' }));
  const host = "import { stdout } from 'node:process';\nstdout.write('an ES module');\n";

  await makeBuild(dataDir, source({ writeParts: async (dir) => writeFiles(dir, { ...parts, 'host/main.js': host }) }));

  const main = path.join(dataDir, 'builds', '1', 'host', 'main.js');
  expect(execFileSync(process.execPath, [main], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })).toBe('an ES module');
});

test('the build copies node.exe and claude.exe into a copy folder that has no exe', async () => {
  for (const folder of [path.join(dataDir, 'runtime', 'node-26.13.0'), path.join(dataDir, 'engines', '2.1.316')]) fs.mkdirSync(folder, { recursive: true });

  await makeBuild(dataDir, source());

  expect(fs.readFileSync(path.join(dataDir, 'runtime', 'node-26.13.0', 'node.exe'), 'utf8')).toBe('node 26.13.0');
  expect(fs.readFileSync(path.join(dataDir, 'engines', '2.1.316', 'claude.exe'), 'utf8')).toBe('engine 2.1.316');
});

function writeFiles(dir: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
}

function fakeElectron(version: string): string {
  const dist = path.join(tmp, `electron-${version}`);
  writeFiles(dist, {
    version,
    'resources/default_app.asar': 'default app',
    'locales/en-US.pak': 'locale',
  });
  fs.copyFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'PING.EXE'), path.join(dist, 'electron.exe'));
  return dist;
}

function fakeBuild(number: number): string {
  const dir = path.join(dataDir, 'builds', String(number));
  writeFiles(dir, { 'window/main.js': `window shell ${number}`, 'window/package.json': '{"main":"main.js"}' });
  return dir;
}

const windowDir = (): string => path.join(dataDir, 'window');

test('the Electron app of the build goes into window, as Harness.exe with the window shell of the build', () => {
  expect(installWindow(dataDir, fakeBuild(1), fakeElectron('45.2.1'))).toBe(true);

  expect(fs.readFileSync(path.join(windowDir(), 'version'), 'utf8')).toBe('45.2.1');
  expect(fs.readFileSync(path.join(windowDir(), 'resources', 'app', 'main.js'), 'utf8')).toBe('window shell 1');
  expect(fs.readdirSync(path.join(windowDir(), 'resources'))).toEqual(['app']);
  expect(fs.existsSync(path.join(windowDir(), 'locales', 'en-US.pak'))).toBe(true);
  expect(fs.existsSync(path.join(windowDir(), 'electron.exe'))).toBe(false);
});

test('a new build with the same Electron replaces only the window shell in window', () => {
  installWindow(dataDir, fakeBuild(1), fakeElectron('45.2.1'));
  writeFiles(windowDir(), { 'Harness.exe': 'the installed Electron', 'resources/app/old.js': 'old' });

  installWindow(dataDir, fakeBuild(2), fakeElectron('45.2.1'));

  expect(fs.readFileSync(path.join(windowDir(), 'Harness.exe'), 'utf8')).toBe('the installed Electron');
  expect(fs.readdirSync(path.join(windowDir(), 'resources', 'app')).sort()).toEqual(['main.js', 'package.json']);
  expect(fs.readFileSync(path.join(windowDir(), 'resources', 'app', 'main.js'), 'utf8')).toBe('window shell 2');
});

test('a new build with a new Electron replaces all of window', () => {
  installWindow(dataDir, fakeBuild(1), fakeElectron('45.2.1'));

  installWindow(dataDir, fakeBuild(2), fakeElectron('46.0.0'));

  expect(fs.readFileSync(path.join(windowDir(), 'version'), 'utf8')).toBe('46.0.0');
  expect(fs.readFileSync(path.join(windowDir(), 'resources', 'app', 'main.js'), 'utf8')).toBe('window shell 2');
});

test('Harness.exe of the build has the name Harness, no company, and the Harness icon in each size', () => {
  installWindow(dataDir, fakeBuild(1), fakeElectron('45.2.1'));

  const resources = ResEdit.NtExecutableResource.from(ResEdit.NtExecutable.from(fs.readFileSync(path.join(windowDir(), 'Harness.exe')), { ignoreCert: true }));
  const [info] = ResEdit.Resource.VersionInfo.fromEntries(resources.entries);
  const [language] = info?.getAllLanguagesForStringValues() ?? [];
  expect(language === undefined ? {} : info?.getStringValues(language)).toMatchObject({ FileDescription: 'Harness', ProductName: 'Harness', InternalName: 'Harness', OriginalFilename: 'Harness.exe', CompanyName: '' });
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(resources.entries);
  expect(groups[0]?.icons.map((icon) => icon.width || 256)).toEqual([16, 24, 32, 48, 64, 256]);
  const icoFile = fs.readFileSync(path.join(windowDir(), 'Harness.ico'));
  const ico = ResEdit.Data.IconFile.from(icoFile);
  expect(ico.icons.map((icon) => icon.width || 256)).toEqual([16, 24, 32, 48, 64, 256]);
  const top = iconPixels(32).subarray(0, 32 * 4);
  expect(icoFile.includes(top)).toBe(true);
  expect(icoFile.equals(harnessIco())).toBe(true);
});

for (const old of ['no stamp', 'the stamp of an older icon'] as const) {
  test(`a window folder from an older build with ${old} is replaced`, () => {
    installWindow(dataDir, fakeBuild(1), fakeElectron('45.2.1'));
    fs.writeFileSync(path.join(windowDir(), 'Harness.ico'), 'the icon of #267');
    if (old === 'no stamp') fs.rmSync(path.join(windowDir(), 'stamp.json'));
    else fs.writeFileSync(path.join(windowDir(), 'stamp.json'), JSON.stringify({ electron: '45.2.1', icon: 'old', info: {} }));

    installWindow(dataDir, fakeBuild(2), fakeElectron('45.2.1'));

    expect(fs.readFileSync(path.join(windowDir(), 'Harness.ico')).equals(harnessIco())).toBe(true);
  });
}

test('a build for apply stages a stamped Electron copy only when the Electron version or the icon differs from window, and deletes old stages', async () => {
  installWindow(dataDir, fakeBuild(1), fakeElectron('45.2.1'));
  fs.mkdirSync(path.join(dataDir, 'window-stages', '1'), { recursive: true });
  const stages = (): string[] => fs.readdirSync(path.join(dataDir, 'window-stages'));

  const same = await makeBuild(dataDir, source(), { publish: false });
  expect(stages()).toEqual([]);

  const newer = await makeBuild(dataDir, source({ electronDist: fakeElectron('46.0.0') }), { publish: false });
  expect(stages()).toEqual([String(newer.number)]);
  const stage = path.join(dataDir, 'window-stages', String(newer.number));
  expect(fs.readFileSync(path.join(stage, 'version'), 'utf8')).toBe('46.0.0');
  expect(fs.readFileSync(path.join(stage, 'Harness.ico')).equals(harnessIco())).toBe(true);
  expect(fs.existsSync(path.join(stage, 'electron.exe'))).toBe(false);
  expect(fs.readFileSync(path.join(windowDir(), 'version'), 'utf8')).toBe('45.2.1');

  fs.writeFileSync(path.join(windowDir(), 'stamp.json'), JSON.stringify({ electron: '45.2.1', icon: 'old', info: {} }));
  const icon = await makeBuild(dataDir, source(), { publish: false });
  expect(stages()).toEqual([String(icon.number)]);
  expect(same.number).toBeLessThan(icon.number);
});

test('while the window shell runs, window stays as it is', async () => {
  installWindow(dataDir, fakeBuild(1), fakeElectron('45.2.1'));
  const harness = path.join(windowDir(), 'Harness.exe');
  fs.copyFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'PING.EXE'), harness);
  const child = spawn(harness, ['-n', '30', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });
  await new Promise((resolve, reject) => child.once('spawn', resolve).once('error', reject));
  try {
    expect(installWindow(dataDir, fakeBuild(2), fakeElectron('45.2.1'))).toBe(false);
  } finally {
    const exited = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await exited;
  }

  expect(fs.readFileSync(path.join(windowDir(), 'resources', 'app', 'main.js'), 'utf8')).toBe('window shell 1');
});

const startWorker = (url: string): string =>
  [
    "import { Worker } from 'node:worker_threads';",
    'export function startJob(): Promise<string> {',
    `  return new Promise((resolve) => new Worker(${url}).once('message', resolve));`,
    '}',
  ].join('\n');

const plainUrl = "new URL('./worker.ts', import.meta.url)";

test('a bundled part ships each worker that its code starts with new URL', async () => {
  const src = path.join(tmp, 'src');
  writeFiles(src, {
    'main.ts': "import { startJob } from './jobs/start.ts';\nstartJob().then((text) => process.stdout.write(text));\n",
    'jobs/start.ts': startWorker(plainUrl),
    'jobs/worker.ts': "import { parentPort } from 'node:worker_threads';\nimport { text } from './text.ts';\nparentPort?.postMessage(text);\n",
    'jobs/text.ts': "export const text: string = 'done in the worker';\n",
  });
  const main = path.join(tmp, 'out', 'main.js');

  await bundlePart(path.join(src, 'main.ts'), main, []);
  fs.rmSync(src, { recursive: true });

  expect(execFileSync(process.execPath, [main], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })).toBe('done in the worker');
});

const postText = (text: string): string => `import { parentPort } from 'node:worker_threads';\nparentPort?.postMessage(${JSON.stringify(text)});\n`;

test('two workers with the same folder and file name ship as two files', async () => {
  const src = path.join(tmp, 'src');
  writeFiles(src, {
    'main.ts': [
      "import { startJob as startA } from './a/jobs/start.ts';",
      "import { startJob as startB } from './b/jobs/start.ts';",
      "Promise.all([startA(), startB()]).then((texts) => process.stdout.write(texts.join(' ')));",
    ].join('\n'),
    'a/jobs/start.ts': startWorker(plainUrl),
    'a/jobs/worker.ts': postText('worker a'),
    'b/jobs/start.ts': startWorker(plainUrl),
    'b/jobs/worker.ts': postText('worker b'),
  });
  const main = path.join(tmp, 'out', 'main.js');

  await bundlePart(path.join(src, 'main.ts'), main, []);
  fs.rmSync(src, { recursive: true });

  expect(execFileSync(process.execPath, [main], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })).toBe('worker a worker b');
});

test('two workers that get one file name stop the bundle', async () => {
  const src = path.join(tmp, 'src');
  writeFiles(src, {
    'main.ts': "import { startJob as startA } from './a-b/start.ts';\nimport { startJob as startB } from './a/start.ts';\nvoid startA();\nvoid startB();\n",
    'a-b/start.ts': startWorker(plainUrl),
    'a-b/worker.ts': postText('worker a-b'),
    'a/start.ts': startWorker("new URL('./b-worker.ts', import.meta.url)"),
    'a/b-worker.ts': postText('worker a/b'),
  });

  await expect(bundlePart(path.join(src, 'main.ts'), path.join(tmp, 'out', 'main.js'), [])).rejects.toThrow(/same worker file/);
});

test.each([
  ['a subfolder', "new URL('./sub/worker.ts', import.meta.url)"],
  ['the parent folder', "new URL('../worker.ts', import.meta.url)"],
  ['a dot in the name', 'new URL("./w.worker.ts", import.meta.url)'],
  ['a template string', 'new URL(`./${name}.ts`, import.meta.url)'],
])('a worker URL in another form stops the bundle: %s', async (_form, url) => {
  const src = path.join(tmp, 'src');
  writeFiles(src, {
    'main.ts': "import { startJob } from './jobs/start.ts';\nvoid startJob();\n",
    'jobs/start.ts': `const name = 'worker';\n${startWorker(url)}`,
  });

  await expect(bundlePart(path.join(src, 'main.ts'), path.join(tmp, 'out', 'main.js'), [])).rejects.toThrow(/still starts a worker from a \.ts file/);
});

test('a bundled part gets the list of Extensions from the folders of the build, and a load error stays in its own Extension', async () => {
  const src = path.join(tmp, 'src');
  writeFiles(src, {
    'main.ts': [
      "import extensions from 'virtual:harness-extensions';",
      'const lines = await Promise.all(',
      '  extensions.map(async (extension: { name: string; load(): Promise<{ default: string }> }) => {',
      '    try {',
      '      return `${extension.name}: ${(await extension.load()).default}`;',
      '    } catch (error) {',
      '      return `${extension.name}: ${(error as Error).message}`;',
      '    }',
      '  }),',
      ');',
      "process.stdout.write(lines.join('\\n'));",
    ].join('\n'),
    'extensions/hello/server.ts': "import { text } from './shared.ts';\nexport default text;\n",
    'extensions/hello/shared.ts': "export const text = 'hello from its server half';\n",
    'extensions/ui-only/ui.tsx': "export default 'ui only';\n",
    'extensions/notes.md': 'not an Extension',
    'more/bad/server.ts': "throw new Error('bad at load');\nexport default 'never';\n",
  });
  const main = path.join(tmp, 'out', 'main.js');

  await bundlePart(path.join(src, 'main.ts'), main, [], [extensionList([path.join(src, 'extensions'), path.join(src, 'more'), path.join(src, 'missing')], 'server.ts')]);
  fs.rmSync(src, { recursive: true });

  expect(execFileSync(process.execPath, [main], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })).toBe(
    'hello: hello from its server half\nbad: bad at load',
  );
});

test.each([
  ['a name that is not lower case', { 'extensions/Hello/ui.tsx': '' }, /Hello/],
  ['a name with a dot', { 'extensions/a.b/ui.tsx': '' }, /a\.b/],
  ['two Extensions with one name', { 'extensions/same/ui.tsx': '', 'more/same/ui.tsx': '' }, /same/],
])('the list of Extensions refuses %s', (_name, files, error) => {
  const src = path.join(tmp, 'src');
  writeFiles(src, files);

  expect(() => extensionList([path.join(src, 'extensions'), path.join(src, 'more')], 'ui.tsx')).toThrow(error);
});

test('the build compiles the Recycle Bin helper, the process helper, the folder size helper, the git helper, the system sampler, and the Explorer window helper into the server folder of the build', async () => {
  await makeBuild(dataDir, source({ writeParts }));

  const dir = path.join(dataDir, 'builds', '1');
  expect(recycleBinHelper(dir)).toBe(path.join(dir, 'server', 'recycle-bin.exe'));
  expect(execFileSync(recycleBinHelper(dir), { input: '', encoding: 'utf8', windowsHide: true })).toBe('');
  expect(processHelper(dir)).toBe(path.join(dir, 'server', 'processes.exe'));
  expect(execFileSync(processHelper(dir), { encoding: 'utf8', windowsHide: true })).toContain(`{"pid":${process.pid},"parent":${process.ppid},"name":"node.exe","start":"`);
  expect(folderSizeHelper(dir)).toBe(path.join(dir, 'server', 'folder-sizes.exe'));
  expect(execFileSync(folderSizeHelper(dir), { input: `walk\t${dir}\n`, encoding: 'utf8', windowsHide: true })).toContain(`\t${dir}\n`);
  expect(gitHelper(dir)).toBe(path.join(dir, 'server', 'git-helper.exe'));
  expect(spawnSync(gitHelper(dir), ['Password:'], { encoding: 'utf8', windowsHide: true, env: {} })).toMatchObject({ status: 1, stdout: '', stderr: expect.stringContaining('runs only inside a Git operation') });
  expect(systemStatsHelper(dir)).toBe(path.join(dir, 'server', 'system-stats.exe'));
  expect(explorerHelper(dir)).toBe(path.join(dir, 'server', 'explorer-window.exe'));
  expect(spawnSync(explorerHelper(dir), [], { encoding: 'utf8', windowsHide: true })).toMatchObject({ status: 2, stderr: expect.stringContaining('Use: explorer-window') });
  expect(fs.readdirSync(builtInSounds(dir))).toEqual(['message-1.wav', 'message-2.wav', 'message-3.wav']);
  const sampler = spawn(systemStatsHelper(dir), [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  let output = '';
  const first = await new Promise<string>((resolve) => sampler.stdout.setEncoding('utf8').on('data', (text: string) => (output += text).includes('\n') && resolve(output)));
  expect(JSON.parse(first.split('\n')[0] ?? '')).toMatchObject({ interval: 1000, cpu: { logical: os.cpus().length } });
  const ended = new Promise<number | null>((resolve) => sampler.once('exit', resolve));
  sampler.stdin.end();
  expect(await ended).toBe(0);
}, 60_000);

function otherBuild(number: number): string {
  const info = JSON.stringify({ number, time: '2026-10-31T20:00:00.000Z', branch: 'other', commit: 'abc123', uncommitted: false, versions });
  writeFiles(path.join(dataDir, 'builds', String(number)), { 'build.json': info, 'window/main.js': 'window shell of the other build' });
  return info;
}

test('a number stays used when current.json names it and its folder is gone', async () => {
  otherBuild(5);
  fs.writeFileSync(path.join(dataDir, 'builds', 'current.json'), JSON.stringify({ current: 7, lastGood: 6 }));

  expect((await makeBuild(dataDir, source())).number).toBe(8);
});

test('a build whose number another build takes first gets the next number', async () => {
  let info = '';
  const { number } = await makeBuild(
    dataDir,
    source({
      writeParts: async (dir) => {
        writeFiles(dir, parts);
        info = otherBuild(1);
      },
    }),
  );

  expect(number).toBe(2);
  expect(fs.readFileSync(path.join(dataDir, 'builds', '1', 'build.json'), 'utf8')).toBe(info);
  expect(readJson(path.join(dataDir, 'builds', '2', 'build.json'))).toMatchObject({ number: 2 });
});

const publishLock = (): string => path.join(dataDir, 'builds', 'publish.lock');

test('a build waits while another build publishes, and then it publishes as the newest build', async () => {
  fs.mkdirSync(path.join(dataDir, 'builds'), { recursive: true });
  fs.writeFileSync(publishLock(), String(process.pid));
  const written = Promise.withResolvers<void>();
  const build = makeBuild(
    dataDir,
    source({
      writeParts: async (dir) => {
        writeFiles(dir, { ...parts, 'window/main.js': 'window shell of the waiting build' });
        written.resolve();
      },
    }),
  );
  await written.promise;
  await new Promise((resolve) => setImmediate(resolve));

  expect(fs.existsSync(path.join(dataDir, 'builds', 'current.json'))).toBe(false);

  const other = Math.max(0, ...buildNumbers(dataDir)) + 1;
  otherBuild(other);
  fs.writeFileSync(path.join(dataDir, 'builds', 'current.json'), JSON.stringify({ current: other, lastGood: other }));
  installWindow(dataDir, path.join(dataDir, 'builds', String(other)), fakeElectron('45.2.1'));
  fs.rmSync(publishLock());
  const { number } = await build;

  expect(number).toBeGreaterThan(other);
  expect(readJson(path.join(dataDir, 'builds', 'current.json'))).toEqual({ current: number, lastGood: other });
  expect(fs.readFileSync(path.join(windowDir(), 'resources', 'app', 'main.js'), 'utf8')).toBe('window shell of the waiting build');
  expect(fs.existsSync(publishLock())).toBe(false);
});

test('a build takes over the publish lock of a build whose process is gone', async () => {
  fs.mkdirSync(path.join(dataDir, 'builds'), { recursive: true });
  fs.writeFileSync(publishLock(), String(spawnSync(process.execPath, ['-e', ''], { windowsHide: true }).pid));

  const { number } = await makeBuild(dataDir, source());

  expect(readJson(path.join(dataDir, 'builds', 'current.json'))).toEqual({ current: number, lastGood: number });
  expect(fs.existsSync(publishLock())).toBe(false);
});

test('the build starts the console list agent of node-pty hidden, so a Terminal that ends opens no console window', () => {
  const target = path.join(tmp, 'node-pty');
  copyNodePty(target);
  expect(fs.readFileSync(path.join(target, 'lib', 'windowsPtyAgent.js'), 'utf8')).toMatch(/child_process_1\.fork\)\([^;]*\{ windowsHide: true \}\);/);
});
