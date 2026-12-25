import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { build as bundle, type BuildOptions, type Plugin } from 'rolldown';
import { build as buildUi } from 'vite';
import {
  applyKeepRules,
  buildFolder,
  buildNumbers,
  builtInSounds,
  harnessPlugin,
  adminHelper,
  adminHelperReferences,
  compileHelper,
  engineCopy,
  explorerHelper,
  folderSizeHelper,
  gitHelper,
  installWindowApp,
  newTmpPath,
  nodeCopy,
  processHelper,
  readCurrent,
  recycleBinHelper,
  systemStatsHelper,
  windowStage,
  writeCurrent,
  type BuildInfo,
} from '@harness/protocol/builds';
import { appIconFile } from '@harness/protocol/app-icons';
import { changelogFile } from '@harness/protocol/changelog';
import { loadConfig } from '@harness/protocol/config';
import { keepPhoneApp } from './android.ts';
import { stopInsidePackage } from './app-package.ts';
import { packagesHint } from './packages.ts';
import { harnessIco, harnessInfo, stampHarnessExe, writeAppIcons } from './harness-icon.ts';

export type BuildSource = {
  repo: string;
  versions: BuildInfo['versions'];
  nodeExe: string;
  engineExe: string;
  electronDist: string;
  writeParts(dir: string): Promise<void>;
};

export type Build = { number: number; installed: boolean };

function git(repo: string, ...args: string[]): string {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_')));
  return execFileSync('git', args, { cwd: repo, encoding: 'utf8', windowsHide: true, env }).trim();
}

function packageVersion(repo: string): { version?: string } {
  try {
    const version: unknown = (JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')) as { version?: unknown }).version;
    return typeof version === 'string' && version !== '' ? { version } : {};
  } catch {
    return {};
  }
}

function nextNumber(dataDir: string): number {
  const current = readCurrent(dataDir);
  return Math.max(0, ...buildNumbers(dataDir), current?.current ?? 0, current?.lastGood ?? 0) + 1;
}

function stagingFolder(dataDir: string): string {
  const folder = newTmpPath(dataDir);
  fs.mkdirSync(folder);
  return folder;
}

function runs(exe: string): boolean {
  try {
    fs.closeSync(fs.openSync(exe, 'r+'));
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ENOENT';
  }
}

function versionIn(folder: string): string | null {
  const file = path.join(folder, 'version');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : null;
}

const stampFile = 'stamp.json';

function stampOf(electronDist: string): string {
  return JSON.stringify({ electron: versionIn(electronDist), icon: createHash('sha256').update(harnessIco()).digest('hex'), info: harnessInfo });
}

function needsElectron(dataDir: string, electronDist: string): boolean {
  const file = path.join(dataDir, 'window', stampFile);
  return !fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== stampOf(electronDist);
}

function prepareElectron(dataDir: string, electronDist: string): string {
  const electron = newTmpPath(dataDir);
  const ico = harnessIco();
  fs.cpSync(electronDist, electron, { recursive: true });
  fs.renameSync(path.join(electron, 'electron.exe'), path.join(electron, 'Harness.exe'));
  stampHarnessExe(path.join(electron, 'Harness.exe'), ico);
  fs.writeFileSync(path.join(electron, 'Harness.ico'), ico);
  fs.rmSync(path.join(electron, 'resources', 'default_app.asar'), { force: true });
  fs.writeFileSync(path.join(electron, stampFile), stampOf(electronDist));
  return electron;
}

function clearStages(dataDir: string, keep: number | null): void {
  const stages = path.dirname(windowStage(dataDir, 1));
  if (!fs.existsSync(stages)) return;
  for (const name of fs.readdirSync(stages)) if (name !== String(keep)) fs.rmSync(path.join(stages, name), { recursive: true, force: true });
}

export function stageWindow(dataDir: string, build: number, electronDist: string): boolean {
  clearStages(dataDir, null);
  if (!needsElectron(dataDir, electronDist)) return false;
  const stage = windowStage(dataDir, build);
  fs.mkdirSync(path.dirname(stage), { recursive: true });
  fs.renameSync(prepareElectron(dataDir, electronDist), stage);
  return true;
}

export function installWindow(dataDir: string, buildDir: string, electronDist: string): boolean {
  const target = path.join(dataDir, 'window');
  if (runs(path.join(target, 'Harness.exe'))) return false;
  clearStages(dataDir, null);
  if (needsElectron(dataDir, electronDist)) {
    const electron = prepareElectron(dataDir, electronDist);
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(electron, target);
  }
  installWindowApp(dataDir, buildDir);
  return true;
}

function copyOnce(dataDir: string, source: string, target: string): void {
  if (fs.existsSync(target)) return;
  const staging = newTmpPath(dataDir);
  fs.copyFileSync(source, staging);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.renameSync(staging, target);
}

function holderGone(lock: string): boolean {
  try {
    process.kill(Number(fs.readFileSync(lock, 'utf8')), 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH';
  }
}

async function holdPublishLock<T>(dataDir: string, publish: () => T): Promise<T> {
  const lock = path.join(dataDir, 'builds', 'publish.lock');
  const until = Date.now() + 60_000;
  for (;;) {
    try {
      fs.writeFileSync(lock, String(process.pid), { flag: 'wx' });
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    if (holderGone(lock)) {
      fs.rmSync(lock, { force: true });
      continue;
    }
    if (Date.now() > until) throw new Error(`${lock} stays for more than 60 s. If no build runs, delete it, then build again.`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  try {
    return publish();
  } finally {
    fs.rmSync(lock, { force: true });
  }
}

export async function makeBuild(dataDir: string, source: BuildSource, options: { publish?: boolean } = {}): Promise<Build> {
  let number = nextNumber(dataDir);
  const staging = stagingFolder(dataDir);
  await source.writeParts(staging);
  fs.writeFileSync(path.join(staging, 'package.json'), JSON.stringify({ type: 'module' }));
  const facts = {
    time: new Date().toISOString(),
    branch: git(source.repo, 'rev-parse', '--abbrev-ref', 'HEAD'),
    commit: git(source.repo, 'rev-parse', 'HEAD'),
    uncommitted: git(source.repo, 'status', '--porcelain') !== '',
    source: source.repo,
    ...packageVersion(source.repo),
    versions: source.versions,
  };
  fs.mkdirSync(path.join(dataDir, 'builds'), { recursive: true });
  return holdPublishLock(dataDir, () => {
    for (; ; number++) {
      const info: BuildInfo = { number, ...facts };
      fs.writeFileSync(path.join(staging, 'build.json'), JSON.stringify(info, null, 2));
      try {
        fs.renameSync(staging, buildFolder(dataDir, number));
        break;
      } catch (error) {
        if (!fs.existsSync(buildFolder(dataDir, number))) throw error;
      }
    }
    copyOnce(dataDir, source.nodeExe, nodeCopy(dataDir, source.versions.node));
    copyOnce(dataDir, source.engineExe, engineCopy(dataDir, source.versions.engine));
    if (options.publish === false) {
      stageWindow(dataDir, number, source.electronDist);
      return { number, installed: false };
    }
    writeCurrent(dataDir, { current: number, lastGood: readCurrent(dataDir)?.current ?? number });
    const installed = installWindow(dataDir, buildFolder(dataDir, number), source.electronDist);
    applyKeepRules(dataDir);
    return { number, installed };
  });
}

const repo = path.join(import.meta.dirname, '..');

function packageDir(from: string, request: string): string {
  return path.dirname(createRequire(path.join(repo, from, 'package.json')).resolve(request));
}

function readVersions(dir: string): { version: string; claudeCodeVersion?: string } {
  return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as { version: string; claudeCodeVersion?: string };
}

const workerUrl = /new URL\(\s*(['"])\.\/([\w-]+)\.ts\1\s*,\s*import\.meta\.url\s*\)/g;

const leftWorkerUrl = /new URL\(\s*(['"`])[^'"`]*\.ts\1\s*,\s*import\.meta\.url\s*\)/;

const extensionListId = 'virtual:harness-extensions';

export function extensionList(folders: readonly string[], half: 'ui.tsx' | 'server.ts'): Plugin {
  const names = new Set<string>();
  const entries: string[] = [];
  const imports: string[] = [];
  for (const folder of folders) {
    if (!fs.existsSync(folder)) continue;
    for (const entry of fs.readdirSync(folder, { withFileTypes: true }).filter((item) => item.isDirectory())) {
      if (!/^[a-z][a-z0-9-]*$/.test(entry.name)) throw new Error(`${path.join(folder, entry.name)}: the name of an Extension uses only a-z, 0-9, and -.`);
      if (names.has(entry.name)) throw new Error(`${path.join(folder, entry.name)}: another folder of this build has the Extension ${entry.name}.`);
      names.add(entry.name);
      const file = path.join(folder, entry.name, half);
      if (!fs.existsSync(file)) continue;
      const server = half === 'ui.tsx' ? `, server: ${fs.existsSync(path.join(folder, entry.name, 'server.ts'))}` : '';
      const shared = path.join(folder, entry.name, 'shared.ts');
      const about = half === 'ui.tsx' && fs.existsSync(shared) ? `, about: shared${entries.length}['shared']?.about` : '';
      if (about !== '') imports.push(`import * as shared${entries.length} from ${JSON.stringify(shared.split(path.sep).join('/'))};\n`);
      entries.push(`{ name: ${JSON.stringify(entry.name)}${server}${about}, load: () => import(${JSON.stringify(file.split(path.sep).join('/'))}) }`);
    }
  }
  const code = `${imports.join('')}export default [${entries.join(', ')}];\n`;
  return {
    name: 'harness-extensions',
    resolveId: (source) => (source === extensionListId ? `\0${extensionListId}` : null),
    load: (id) => (id === `\0${extensionListId}` ? code : null),
  };
}

export async function bundlePart(input: string, file: string, external: string[], plugins: Plugin[] = []): Promise<void> {
  const workers = new Map<string, string>();
  const shipWorkers: Plugin = {
    name: 'ship-workers',
    transform(code, id) {
      if (!code.includes('import.meta.url')) return null;
      return code.replace(workerUrl, (_match, _quote: string, name: string) => {
        const source = path.join(path.dirname(id), `${name}.ts`);
        const output = path.relative(repo, source).replace(/\.ts$/, '.js').replace(/[^\w.-]/g, '-');
        const other = workers.get(output);
        if (other !== undefined && other !== source) throw new Error(`${source} and ${other} get the same worker file ${output}. Rename one of them.`);
        workers.set(output, source);
        return `new URL('./${output}', import.meta.url)`;
      });
    },
    renderChunk(code, chunk) {
      const left = leftWorkerUrl.exec(code);
      if (left !== null) {
        throw new Error(`${chunk.facadeModuleId ?? chunk.fileName} still starts a worker from a .ts file: ${left[0]}. Start each worker with new URL('./<name>.ts', import.meta.url).`);
      }
      return null;
    },
  };
  const options = (entry: string, out: string): BuildOptions => ({
    input: entry,
    platform: 'node',
    external,
    logLevel: 'warn',
    plugins: [shipWorkers, ...plugins],
    output: { file: out, format: 'esm', codeSplitting: false },
  });
  await bundle(options(input, file));
  for (const [output, source] of workers) await bundle(options(source, path.join(path.dirname(file), output)));
}

export function copyNodePty(target: string): void {
  const source = path.join(repo, 'node_modules', 'node-pty');
  const native = path.join('prebuilds', `${process.platform}-${process.arch}`);
  for (const part of ['package.json', 'lib', native]) fs.cpSync(path.join(source, part), path.join(target, part), { recursive: true, filter: (file) => !file.endsWith('.pdb') && !file.endsWith('.map') });
  const agent = path.join(target, 'lib', 'windowsPtyAgent.js');
  const fork = '[_this._innerPid.toString()]);';
  const text = fs.readFileSync(agent, 'utf8');
  if (!text.includes(fork)) throw new Error(`The fork of the console list agent in ${agent} changed: give it windowsHide: true again.`);
  fs.writeFileSync(agent, text.replace(fork, '[_this._innerPid.toString()], { windowsHide: true });'));
}

export function compileRecycleBin(file: string, icon?: string): void {
  compileHelper(path.join(repo, 'server', 'src', 'recycle-bin.cs'), file, [], 'exe', icon);
}

function extensionFolders(): string[] {
  const extra = process.env.HARNESS_EXTRA_EXTENSIONS;
  return [path.join(repo, 'extensions'), ...(extra === undefined || extra === '' ? [] : extra.split(path.delimiter))];
}

export async function writeParts(dir: string): Promise<void> {
  const folders = extensionFolders();
  const bundles: Array<[string, string[], Plugin[]]> = [
    ['host', ['node-pty'], []],
    ['server', [], [extensionList(folders, 'server.ts')]],
    ['window', ['electron'], []],
  ];
  for (const [part, external, plugins] of bundles) await bundlePart(path.join(repo, part, 'src', 'main.ts'), path.join(dir, part, 'main.js'), external, plugins);
  copyNodePty(path.join(dir, 'host', 'node_modules', 'node-pty'));
  await bundle({
    input: path.join(repo, 'window', 'src', 'preload.ts'),
    platform: 'node',
    external: ['electron'],
    logLevel: 'warn',
    output: { file: path.join(dir, 'window', 'preload.js'), format: 'cjs', codeSplitting: false },
  });
  await bundle({
    input: path.join(repo, 'window', 'src', 'starting.ts'),
    platform: 'browser',
    logLevel: 'warn',
    output: { file: path.join(dir, 'window', 'starting.js'), format: 'iife', codeSplitting: false },
  });
  fs.copyFileSync(path.join(repo, 'window', 'src', 'starting.html'), path.join(dir, 'window', 'starting.html'));
  fs.copyFileSync(path.join(repo, 'window', 'src', 'rescue.html'), path.join(dir, 'window', 'rescue.html'));
  fs.cpSync(path.join(repo, 'extensions', 'inbox', 'sounds'), builtInSounds(dir), { recursive: true });
  fs.cpSync(path.join(repo, 'plugin'), harnessPlugin(dir), { recursive: true });
  fs.copyFileSync(path.join(repo, 'CHANGELOG.md'), changelogFile(dir));
  writeAppIcons(path.join(dir, 'window', 'icons'));
  const app = { name: 'harness', productName: 'Harness', private: true, type: 'module', main: 'main.js' };
  fs.writeFileSync(path.join(dir, 'window', 'package.json'), JSON.stringify(app, null, 2));
  await buildUi({
    root: path.join(repo, 'ui'),
    configFile: path.join(repo, 'ui', 'vite.config.ts'),
    logLevel: 'warn',
    plugins: [extensionList(folders, 'ui.tsx')],
    build: { outDir: path.join(dir, 'ui'), emptyOutDir: true },
  });
  const icon = path.join(dir, 'window', 'icons', appIconFile('harness'));
  compileRecycleBin(recycleBinHelper(dir), icon);
  compileHelper(path.join(repo, 'server', 'src', 'registry', 'processes.cs'), processHelper(dir), [], 'exe', icon);
  compileHelper(path.join(repo, 'server', 'src', 'folder-sizes.cs'), folderSizeHelper(dir), [], 'exe', icon);
  compileHelper(path.join(repo, 'server', 'src', 'git', 'git-helper.cs'), gitHelper(dir), [], 'exe', icon);
  compileHelper(path.join(repo, 'server', 'src', 'system-stats.cs'), systemStatsHelper(dir), ['System.Management.dll'], 'exe', icon);
  compileHelper(path.join(repo, 'window', 'src', 'explorer-window.cs'), explorerHelper(dir), ['System.Windows.Forms.dll'], 'exe', icon);
  compileHelper(path.join(repo, 'server', 'src', 'admin-helper.cs'), adminHelper(dir), adminHelperReferences, 'winexe', icon);
}

function electronDist(): string {
  const dist = path.join(packageDir('window', 'electron/package.json'), 'dist');
  if (!fs.existsSync(path.join(dist, 'electron.exe'))) {
    throw new Error(`${dist} has no electron.exe. Run node node_modules/electron/install.js, then build again.`);
  }
  return dist;
}

export function realSource(): BuildSource {
  const sdk = readVersions(packageDir('server', '@anthropic-ai/claude-agent-sdk'));
  if (sdk.claudeCodeVersion === undefined) throw new Error('The package.json of the Agent SDK has no claudeCodeVersion.');
  return {
    repo,
    versions: {
      node: process.versions.node,
      electron: readVersions(packageDir('window', 'electron/package.json')).version,
      sdk: sdk.version,
      engine: sdk.claudeCodeVersion,
    },
    nodeExe: process.execPath,
    engineExe: path.join(packageDir('server', '@anthropic-ai/claude-agent-sdk-win32-x64/package.json'), 'claude.exe'),
    electronDist: electronDist(),
    writeParts,
  };
}

export function failedBuild(error: unknown): never {
  const hint = packagesHint(repo);
  if (hint !== null) process.stderr.write(`${hint}\n`);
  throw error;
}

if (import.meta.main) {
  stopInsidePackage('build');
  const config = loadConfig(process.env);
  const { number, installed } = await Promise.resolve().then(() => makeBuild(config.dataDir, realSource())).catch(failedBuild);
  const dir = buildFolder(config.dataDir, number);
  const current = readCurrent(config.dataDir)?.current;
  if (current === number) {
    process.stdout.write(`Build ${number} is in ${dir}. It is the current build.\n`);
    process.stdout.write(
      installed
        ? `${path.join(config.dataDir, 'window', 'Harness.exe')} has the window shell of build ${number}.\n`
        : 'The window shell runs, so window keeps its old app. Stop the window shell, then build again to replace it.\n',
    );
  } else {
    process.stdout.write(`Build ${number} is in ${dir}. Build ${current} published after it, so build ${current} is the current build.\n`);
  }
  process.stdout.write('A Session host that runs keeps its build until npm run quit. Then start Harness.exe again.\n');
  const phone = keepPhoneApp(config.dataDir, process.env);
  if (phone !== null) process.stdout.write(`${phone}\n`);
}
