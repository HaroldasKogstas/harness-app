import fs from 'node:fs';
import path from 'node:path';
import { whenFree } from './files.ts';

export type OwnFolder = { root: string; env: Record<string, string> };

export type OwnFolderPlaces = { dataDir: string; claudeFolder: string; configFile: string };

const linked = ['agents', 'commands', 'output-styles', 'rules', 'skills', 'workflows'];

const copied = ['settings.json', 'settings.local.json', 'keybindings.json', 'policy-limits.json', 'remote-settings.json'];

const idPattern = /^[\w-]+$/;

export const incognitoFolders = (dataDir: string): string => path.join(dataDir, 'incognito');

export const incognitoFolder = (dataDir: string, sessionId: string): string => path.join(incognitoFolders(dataDir), sessionId);

export function isOwnFile(dataDir: string, file: string): boolean {
  const [key, part, ...rest] = path.relative(incognitoFolders(dataDir), file).split(path.sep);
  return key !== undefined && idPattern.test(key) && part === 'files' && rest.length > 0;
}

function copyIfThere(from: string, to: string): void {
  try {
    whenFree(() => fs.copyFileSync(from, to));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

const isFolder = (at: string): boolean => fs.statSync(at, { throwIfNoEntry: false })?.isDirectory() === true;

function linkFolder(from: string, to: string): void {
  if (!fs.existsSync(to) && isFolder(from)) fs.symlinkSync(fs.realpathSync(from), to, 'junction');
}

function copyFiles(from: string, to: string): void {
  fs.mkdirSync(to, { recursive: true });
  for (const name of fs.readdirSync(from)) if (!isFolder(path.join(from, name))) copyIfThere(path.join(from, name), path.join(to, name));
}

function takePlugins(from: string, to: string): void {
  copyFiles(from, to);
  for (const name of fs.readdirSync(from)) {
    if (name === 'store') copyFiles(path.join(from, name), path.join(to, name));
    else linkFolder(path.join(from, name), path.join(to, name));
  }
}

export function makeOwnFolder({ dataDir, claudeFolder, configFile }: OwnFolderPlaces, sessionId: string): OwnFolder {
  if (!idPattern.test(sessionId)) throw new Error('An incognito folder needs the ID of a Session.');
  const root = incognitoFolder(dataDir, sessionId);
  const claude = path.join(root, 'claude');
  const temp = path.join(root, 'temp');
  fs.mkdirSync(claude, { recursive: true });
  fs.mkdirSync(temp, { recursive: true });
  copyIfThere(configFile, path.join(claude, '.claude.json'));
  const entries = fs.existsSync(claudeFolder) ? fs.readdirSync(claudeFolder, { withFileTypes: true }) : [];
  for (const { name } of entries) {
    const from = path.join(claudeFolder, name);
    if (copied.includes(name) || (/\.md$/i.test(name) && fs.statSync(from, { throwIfNoEntry: false })?.isFile() === true)) copyIfThere(from, path.join(claude, name));
    else if (linked.includes(name)) linkFolder(from, path.join(claude, name));
    else if (name === 'plugins' && isFolder(from)) takePlugins(from, path.join(claude, name));
  }
  return { root, env: ownEnvironment(root, claudeFolder) };
}

export const ownEnvironment = (root: string, claudeFolder: string): Record<string, string> => ({
  CLAUDE_CONFIG_DIR: path.join(root, 'claude'),
  CLAUDE_SECURESTORAGE_CONFIG_DIR: claudeFolder,
  CLAUDE_CODE_TMPDIR: path.join(root, 'temp'),
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
});

function linksIn(folder: string): string[] {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(folder, entry.name);
    return fs.lstatSync(full).isSymbolicLink() ? [full] : entry.isDirectory() ? linksIn(full) : [];
  });
}

function unlink(link: string): void {
  try {
    fs.unlinkSync(link);
  } catch {
    fs.rmdirSync(link);
  }
}

export function removeOwnFolder(dataDir: string, sessionId: string): boolean {
  if (!idPattern.test(sessionId)) return false;
  const root = incognitoFolder(dataDir, sessionId);
  try {
    if (fs.lstatSync(root).isSymbolicLink()) {
      unlink(root);
      return true;
    }
    for (const link of linksIn(root)) unlink(link);
    if (linksIn(root).length > 0) return false;
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 2, retryDelay: 50 });
    return !fs.existsSync(root);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT';
  }
}

export function sweepOwnFolders(dataDir: string, running: ReadonlySet<string>): string[] {
  const all = incognitoFolders(dataDir);
  if (!fs.existsSync(all)) return [];
  const left = fs.readdirSync(all).filter((name) => !running.has(name) && !removeOwnFolder(dataDir, name));
  if (running.size === 0 && left.length === 0) {
    try {
      fs.rmdirSync(all);
    } catch {}
  }
  return left;
}
