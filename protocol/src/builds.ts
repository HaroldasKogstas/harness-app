import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ConfigError } from './config.ts';
import { replaceFile } from './files.ts';
import type { WhatsNew } from './changelog.ts';
import type { UpdateState } from './update.ts';

export const BuildInfo = z.object({
  number: z.number().int().positive(),
  time: z.string(),
  branch: z.string(),
  commit: z.string(),
  uncommitted: z.boolean(),
  source: z.string().optional(),
  version: z.string().optional(),
  versions: z.object({ node: z.string(), electron: z.string(), sdk: z.string(), engine: z.string() }),
});

export type BuildInfo = z.infer<typeof BuildInfo>;

export const CurrentBuilds = z.object({ current: z.number().int().positive(), lastGood: z.number().int().positive() });

export type CurrentBuilds = z.infer<typeof CurrentBuilds>;

export function buildFolder(dataDir: string, number: number): string {
  return path.join(dataDir, 'builds', String(number));
}

export function nodeCopy(dataDir: string, version: string): string {
  return path.join(dataDir, 'runtime', `node-${version}`, 'node.exe');
}

export function engineCopy(dataDir: string, version: string): string {
  return path.join(dataDir, 'engines', version, 'claude.exe');
}

export function recycleBinHelper(buildDir: string): string {
  return path.join(buildDir, 'server', 'recycle-bin.exe');
}

export function processHelper(buildDir: string): string {
  return path.join(buildDir, 'server', 'processes.exe');
}

export function folderSizeHelper(buildDir: string): string {
  return path.join(buildDir, 'server', 'folder-sizes.exe');
}

export function gitHelper(buildDir: string): string {
  return path.join(buildDir, 'server', 'git-helper.exe');
}

export function systemStatsHelper(buildDir: string): string {
  return path.join(buildDir, 'server', 'system-stats.exe');
}

export function explorerHelper(buildDir: string): string {
  return path.join(buildDir, 'server', 'explorer-window.exe');
}

export function adminHelper(buildDir: string): string {
  return path.join(buildDir, 'server', 'admin-helper.exe');
}

export function builtInSounds(buildDir: string): string {
  return path.join(buildDir, 'server', 'sounds');
}

export function harnessPlugin(buildDir: string): string {
  return path.join(buildDir, 'plugin');
}

export const adminHelperReferences = ['System.Web.Extensions.dll', 'WPF\\UIAutomationClient.dll', 'WPF\\UIAutomationTypes.dll', 'WPF\\WindowsBase.dll'];

export function compileHelper(source: string, file: string, references: readonly string[] = [], target: 'exe' | 'winexe' = 'exe', icon?: string): void {
  const csc = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  const result = spawnSync(csc, ['/nologo', `/target:${target}`, '/optimize+', '/warnaserror+', ...references.map((name) => `/r:${name}`), ...(icon === undefined ? [] : [`/win32icon:${icon}`]), `/out:${file}`, source], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.status !== 0) throw new Error(`${csc} cannot compile ${source}:\n${result.error?.message ?? result.stdout}`);
}

export function buildNumbers(dataDir: string): number[] {
  const builds = path.join(dataDir, 'builds');
  if (!fs.existsSync(builds)) return [];
  return fs
    .readdirSync(builds)
    .filter((name) => /^\d+$/.test(name))
    .map(Number)
    .sort((a, b) => b - a);
}

function readJson<T>(file: string, schema: z.ZodType<T>): T {
  let parsed: ReturnType<typeof schema.safeParse>;
  try {
    parsed = schema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    throw new ConfigError(`Cannot read ${file}.`);
  }
  if (!parsed.success) throw new ConfigError(`${file} is not valid: ${parsed.error.message}`);
  return parsed.data;
}

export function readCurrent(dataDir: string): CurrentBuilds | null {
  const file = path.join(dataDir, 'builds', 'current.json');
  if (!fs.existsSync(file)) return null;
  try {
    return readJson(file, CurrentBuilds);
  } catch (error) {
    const whole = buildNumbers(dataDir).filter((number) => fs.existsSync(path.join(buildFolder(dataDir, number), 'build.json')));
    const ran = readApplies(dataDir).at(-1)?.running;
    const current = whole.find((number) => number === ran) ?? whole[0];
    if (current === undefined) throw error;
    return { current, lastGood: whole.find((number) => number < current) ?? current };
  }
}

export function readBuildInfo(buildDir: string): BuildInfo {
  return readJson(path.join(buildDir, 'build.json'), BuildInfo);
}

export type StartCommand = { command: string; args: string[]; cwd: string };

export function startCommand(dataDir: string, part: 'host' | 'server', build?: number): StartCommand {
  const current = readCurrent(dataDir);
  if (current === null) throw new ConfigError(`${path.join(dataDir, 'builds')} has no current build. Run npm run build.`);
  const dir = buildFolder(dataDir, build ?? current.current);
  const info = readBuildInfo(dir);
  return { command: nodeCopy(dataDir, info.versions.node), args: [path.join(dir, part, 'main.js')], cwd: dir };
}

export function newTmpPath(dataDir: string): string {
  const parent = path.join(dataDir, 'tmp', 'builds');
  fs.mkdirSync(parent, { recursive: true });
  return path.join(parent, randomUUID());
}

function removeBuild(dataDir: string, number: number): void {
  const trash = newTmpPath(dataDir);
  try {
    fs.renameSync(buildFolder(dataDir, number), trash);
    fs.rmSync(trash, { recursive: true, force: true });
  } catch {}
}

function removeCopy(folder: string, exe: string): void {
  try {
    fs.rmSync(path.join(folder, exe), { force: true });
    fs.rmSync(folder, { recursive: true, force: true });
  } catch {}
}

function children(dir: string): string[] {
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
}

function removeOlderThan(dir: string, hours: number): void {
  const limit = Date.now() - hours * 60 * 60 * 1000;
  for (const name of children(dir)) {
    const entry = path.join(dir, name);
    try {
      if (fs.statSync(entry).mtimeMs < limit) fs.rmSync(entry, { recursive: true, force: true });
    } catch {}
  }
}

function adminBuild(dataDir: string): number | undefined {
  try {
    const { build } = JSON.parse(fs.readFileSync(path.join(dataDir, 'admin.json'), 'utf8')) as { build?: unknown };
    return typeof build === 'number' ? build : undefined;
  } catch {
    return undefined;
  }
}

const runningFile = (dataDir: string): string => path.join(dataDir, 'builds', 'running.json');

export function readRunning(dataDir: string): number[] {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(runningFile(dataDir), 'utf8'));
    return Array.isArray(parsed) ? parsed.filter((item): item is number => Number.isInteger(item)) : [];
  } catch {
    return [];
  }
}

export function writeRunning(dataDir: string, builds: readonly number[]): void {
  const file = runningFile(dataDir);
  const next = `${file}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(next, JSON.stringify(builds));
  replaceFile(next, file);
}

function removeLeftTemps(dir: string): void {
  const limit = Date.now() - 24 * 60 * 60 * 1000;
  for (const name of children(dir)) {
    if (!/\.json\.\d+\.tmp$/.test(name)) continue;
    const file = path.join(dir, name);
    try {
      if (fs.statSync(file).mtimeMs < limit) fs.rmSync(file, { force: true });
    } catch {}
  }
}

export function applyKeepRules(dataDir: string): void {
  removeLeftTemps(dataDir);
  removeLeftTemps(path.join(dataDir, 'builds'));
  removeOlderThan(path.join(dataDir, 'logs'), 14 * 24);
  removeOlderThan(path.join(dataDir, 'tmp', 'builds'), 24);
  const runtime = path.join(dataDir, 'runtime');
  const engines = path.join(dataDir, 'engines');
  const nodeFolders = children(runtime).filter((name) => name.startsWith('node-'));
  const engineFolders = children(engines);
  const current = readCurrent(dataDir);
  const named = [current?.current, current?.lastGood, adminBuild(dataDir), ...readRunning(dataDir)];
  for (const number of buildNumbers(dataDir).slice(10)) {
    if (!named.includes(number)) removeBuild(dataDir, number);
  }
  const kept = buildNumbers(dataDir).flatMap((number) => {
    const dir = buildFolder(dataDir, number);
    try {
      return [readBuildInfo(dir).versions];
    } catch (error) {
      if (fs.existsSync(dir)) throw error;
      return [];
    }
  });
  for (const folder of nodeFolders) {
    if (!kept.some((versions) => `node-${versions.node}` === folder)) removeCopy(path.join(runtime, folder), 'node.exe');
  }
  for (const folder of engineFolders) {
    if (!kept.some((versions) => versions.engine === folder)) removeCopy(path.join(engines, folder), 'claude.exe');
  }
}

export function writeCurrent(dataDir: string, current: CurrentBuilds): void {
  const file = path.join(dataDir, 'builds', 'current.json');
  const next = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(next, JSON.stringify(current), { flush: true });
  replaceFile(next, file);
}

export const ApplyResult = z.object({
  build: z.number().int(),
  ok: z.boolean(),
  running: z.number().int(),
  parts: z.array(z.enum(['host', 'server', 'window', 'ui'])),
  error: z.string().nullable(),
  log: z.string(),
  time: z.string(),
});

export type ApplyResult = z.infer<typeof ApplyResult>;

export type BuildRow = { number: number; time: string; branch: string; commit: string; uncommitted: boolean; version?: string; state: 'good' | 'failed'; current: boolean; lastGood: boolean };

export type BuildsList = { builds: BuildRow[]; last: ApplyResult | null; update?: UpdateState; whatsNew?: WhatsNew | null };

export type BuildsView = BuildsList & { running: number | 'roll-back' | null };

export type BuildRequest = { __host: 'apply'; build: number } | { __host: 'roll-back' };

const appliesKept = 20;

const appliesFile = (dataDir: string): string => path.join(dataDir, 'builds', 'applies.json');

export function readApplies(dataDir: string): ApplyResult[] {
  let json: unknown;
  try {
    json = JSON.parse(fs.readFileSync(appliesFile(dataDir), 'utf8'));
  } catch {
    return [];
  }
  if (!Array.isArray(json)) return [];
  return json.flatMap((item) => {
    const parsed = ApplyResult.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

export function appendApply(dataDir: string, result: ApplyResult): void {
  const file = appliesFile(dataDir);
  const next = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(next, JSON.stringify([...readApplies(dataDir), result].slice(-appliesKept)));
    replaceFile(next, file);
  } catch {
    fs.rmSync(next, { force: true });
  }
}

export type BuildPart = 'host' | 'server' | 'window' | 'ui';

const buildParts: readonly BuildPart[] = ['host', 'server', 'window', 'ui'];

function partHash(dir: string): string {
  const hash = createHash('sha256');
  const visit = (folder: string): void => {
    for (const name of children(folder).sort()) {
      const entry = path.join(folder, name);
      if (fs.statSync(entry).isDirectory()) visit(entry);
      else if (!name.endsWith('.exe')) hash.update(`${path.relative(dir, entry)}\0`).update(fs.readFileSync(entry));
    }
  };
  visit(dir);
  return hash.digest('hex');
}

export function changedParts(dataDir: string, from: number, to: number): BuildPart[] {
  const [a, b] = [buildFolder(dataDir, from), buildFolder(dataDir, to)];
  const [va, vb] = [readBuildInfo(a).versions, readBuildInfo(b).versions];
  const changed = new Set(buildParts.filter((part) => partHash(path.join(a, part)) !== partHash(path.join(b, part))));
  if (va.node !== vb.node) changed.add('host').add('server');
  if (va.engine !== vb.engine || va.sdk !== vb.sdk) changed.add('server');
  if (va.electron !== vb.electron || newStage(dataDir, to)) changed.add('window');
  return buildParts.filter((part) => changed.has(part));
}

export function partsToSwitch(dataDir: string, running: { server: number; ui: number }, to: number): BuildPart[] {
  const installed = path.join(dataDir, 'window', 'resources', 'app');
  const window = path.join(buildFolder(dataDir, to), 'window');
  const versions = (build: number): string => readBuildInfo(buildFolder(dataDir, build)).versions.electron;
  const parts = new Set([...changedParts(dataDir, running.server, to).filter((part) => part === 'server' || part === 'host'), ...changedParts(dataDir, running.ui, to).filter((part) => part === 'ui' || part === 'window')]);
  if (fs.existsSync(installed) && partHash(installed) === partHash(window) && versions(running.ui) === versions(to) && !newStage(dataDir, to)) parts.delete('window');
  else if (fs.existsSync(installed) && partHash(installed) !== partHash(window)) parts.add('window');
  return buildParts.filter((part) => parts.has(part));
}

export function windowStage(dataDir: string, build: number): string {
  return path.join(dataDir, 'window-stages', String(build));
}

function stampIn(dir: string): string | null {
  try {
    return fs.readFileSync(path.join(dir, 'stamp.json'), 'utf8');
  } catch {
    return null;
  }
}

function newStage(dataDir: string, build: number): boolean {
  const stage = windowStage(dataDir, build);
  return fs.existsSync(stage) && stampIn(stage) !== stampIn(path.join(dataDir, 'window'));
}

export function pendingStage(dataDir: string): string | null {
  try {
    const current = readCurrent(dataDir)?.current;
    return current !== undefined && newStage(dataDir, current) ? windowStage(dataDir, current) : null;
  } catch {
    return null;
  }
}

async function renameWhenFree(from: string, to: string, waitMs: number): Promise<void> {
  const until = Date.now() + waitMs;
  for (;;) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (error) {
      if (Date.now() > until || !['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

export async function switchWindow(dataDir: string, build: number, waitMs = 15_000): Promise<void> {
  const stage = windowStage(dataDir, build);
  if (newStage(dataDir, build)) {
    const target = path.join(dataDir, 'window');
    const old = newTmpPath(dataDir);
    await renameWhenFree(target, old, waitMs);
    try {
      await renameWhenFree(stage, target, waitMs);
    } catch (error) {
      await renameWhenFree(old, target, waitMs);
      throw error;
    }
    fs.rmSync(old, { recursive: true, force: true });
  }
  installWindowApp(dataDir, buildFolder(dataDir, build));
}

export function installWindowApp(dataDir: string, buildDir: string): void {
  const target = path.join(dataDir, 'window', 'resources', 'app');
  const app = newTmpPath(dataDir);
  fs.cpSync(path.join(buildDir, 'window'), app, { recursive: true });
  const old = newTmpPath(dataDir);
  if (fs.existsSync(target)) replaceFile(target, old);
  try {
    replaceFile(app, target);
  } catch (error) {
    if (fs.existsSync(old)) replaceFile(old, target);
    throw error;
  }
  try {
    fs.rmSync(old, { recursive: true, force: true });
  } catch {}
}
