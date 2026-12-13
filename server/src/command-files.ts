import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { definitionMax, frontMatter, type CommandFile, type CommandSource } from '@harness/protocol/slash';

export type PluginRoot = { name: string; path: string };

export type CommandPlaces = { claudeFolder: string; managedFolder?: string; home?: string; cwd: string | null; added?: readonly string[]; plugins: readonly PluginRoot[] };

export type CommandFiles = {
  seen(plugins: readonly PluginRoot[]): void;
  find(name: string, at: { cwd: string | null; added: readonly string[] }): Promise<CommandFile | null>;
};

type Found = { path: string; kind: CommandFile['kind'] };

const badChars = '\\/:*?"<>|';

export function nameParts(name: string): string[] | null {
  if (name.length > 300 || name.includes('..') || /[\\/]/.test(name) || /^[a-z]:/i.test(name)) return null;
  const parts = name.split(':');
  const good = (part: string): boolean => part !== '' && part !== '.' && part.trim() === part && [...part].every((char) => char.charCodeAt(0) >= 32 && !badChars.includes(char));
  return parts.every(good) ? parts : null;
}

const statOf = (target: string) => fs.stat(target).catch(() => null);

const isFile = async (target: string): Promise<boolean> => (await statOf(target))?.isFile() === true;

async function subfolders(folder: string): Promise<string[]> {
  const entries = await fs.readdir(folder, { withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isDirectory() || entry.isSymbolicLink()).map((entry) => entry.name);
}

async function nameOf(file: string): Promise<string | null> {
  const handle = await fs.open(file, 'r').catch(() => null);
  if (handle === null) return null;
  try {
    const buffer = Buffer.alloc(8192);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    return frontMatter(new TextDecoder().decode(buffer.subarray(0, bytesRead))).fields.find(([key]) => key === 'name')?.[1] ?? null;
  } finally {
    await handle.close();
  }
}

async function skillIn(folder: string, name: string): Promise<string | null> {
  const direct = path.join(folder, name, 'SKILL.md');
  if (await isFile(direct)) return direct;
  for (const entry of await subfolders(folder)) {
    const file = path.join(folder, entry, 'SKILL.md');
    if ((await nameOf(file)) === name) return file;
  }
  return null;
}

async function commandIn(folder: string, parts: readonly string[]): Promise<Found | null> {
  const file = path.join(folder, ...parts.slice(0, -1), `${parts.at(-1)}.md`);
  if (await isFile(file)) return { path: file, kind: 'command' };
  const skill = path.join(folder, ...parts, 'SKILL.md');
  return (await isFile(skill)) ? { path: skill, kind: 'skill' } : null;
}

async function projectChain(cwd: string, home: string): Promise<string[]> {
  const chain: string[] = [];
  const stop = path.resolve(home).toLowerCase();
  for (let dir = path.resolve(cwd); dir.toLowerCase() !== stop; ) {
    chain.push(dir);
    const up = path.dirname(dir);
    if (up === dir || (await statOf(path.join(dir, '.git'))) !== null) break;
    dir = up;
  }
  return chain;
}

async function readJson(file: string): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = JSON.parse(await fs.readFile(file, 'utf8'));
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const listed = (value: unknown): string[] => (typeof value === 'string' ? [value] : Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);

async function pluginFile(root: string, rest: readonly string[]): Promise<Found | null> {
  const manifest = await readJson(path.join(root, '.claude-plugin', 'plugin.json'));
  const [skill] = rest;
  if (rest.length === 1 && skill !== undefined) {
    const inSkills = await skillIn(path.join(root, 'skills'), skill);
    if (inSkills !== null) return { path: inSkills, kind: 'skill' };
    for (const folder of [...listed(manifest?.['skills']).map((entry) => path.resolve(root, entry)), root]) {
      const own = path.join(folder, 'SKILL.md');
      if ((await isFile(own)) && ((await nameOf(own)) ?? path.basename(folder)) === skill) return { path: own, kind: 'skill' };
      const inside = folder === root ? null : await skillIn(folder, skill);
      if (inside !== null) return { path: inside, kind: 'skill' };
    }
  }
  const command = await commandIn(path.join(root, 'commands'), rest);
  if (command !== null) return command;
  for (const target of listed(manifest?.['commands']).map((entry) => path.resolve(root, entry))) {
    if (!target.toLowerCase().endsWith('.md')) {
      const inside = await commandIn(target, rest);
      if (inside !== null) return inside;
    } else if (rest.length === 1 && path.basename(target).slice(0, -3) === skill && (await isFile(target))) return { path: target, kind: 'command' };
  }
  return null;
}

async function inside(root: string, file: string): Promise<boolean> {
  const [base, real] = await Promise.all([fs.realpath(root).catch(() => null), fs.realpath(file).catch(() => null)]);
  if (base === null || real === null) return false;
  const relative = path.relative(base, real);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

async function readDefinition(file: string, found: { source: CommandSource; kind: CommandFile['kind']; plugin?: string }): Promise<CommandFile> {
  const handle = await fs.open(file, 'r');
  try {
    const { size } = await handle.stat();
    const buffer = Buffer.alloc(Math.min(size, definitionMax));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    return { ...found, path: file, text: new TextDecoder().decode(buffer.subarray(0, bytesRead)), size, cut: size > definitionMax };
  } finally {
    await handle.close();
  }
}

export async function findCommandFile(name: string, places: CommandPlaces): Promise<CommandFile | null> {
  const parts = nameParts(name);
  if (parts === null) return null;
  const roots: Array<{ source: CommandSource; root: string }> = [
    ...(places.managedFolder === undefined ? [] : [{ source: 'managed' as const, root: path.join(places.managedFolder, '.claude') }]),
    { source: 'user', root: places.claudeFolder },
    ...(places.cwd === null ? [] : await projectChain(places.cwd, places.home ?? os.homedir())).map((dir) => ({ source: 'project' as const, root: path.join(dir, '.claude') })),
    ...(places.added ?? []).map((dir) => ({ source: 'added' as const, root: path.join(dir, '.claude') })),
  ];
  if (parts.length === 1) {
    for (const { source, root } of roots) {
      const file = await skillIn(path.join(root, 'skills'), name);
      if (file !== null) return readDefinition(file, { source, kind: 'skill' });
    }
  }
  for (const { source, root } of roots) {
    const found = await commandIn(path.join(root, 'commands'), parts);
    if (found !== null) return readDefinition(found.path, { source, kind: found.kind });
  }
  const [plugin, ...rest] = parts;
  if (plugin === undefined || rest.length === 0) return null;
  for (const root of places.plugins.filter((item) => item.name === plugin)) {
    const found = await pluginFile(root.path, rest);
    if (found !== null && (await inside(root.path, found.path))) return readDefinition(found.path, { source: 'plugin', plugin, kind: found.kind });
  }
  return null;
}

async function installedPlugins(claudeFolder: string): Promise<PluginRoot[]> {
  const plugins = (await readJson(path.join(claudeFolder, 'plugins', 'installed_plugins.json')))?.['plugins'];
  if (plugins === null || typeof plugins !== 'object') return [];
  return Object.entries(plugins).flatMap(([key, entries]) =>
    (Array.isArray(entries) ? entries : []).flatMap((entry: { installPath?: unknown } | null) => (typeof entry?.installPath === 'string' ? [{ name: key.split('@')[0] ?? key, path: entry.installPath }] : [])),
  );
}

export function createCommandFiles(options: { claudeFolder: string; managedFolder?: string; harnessPlugin?: () => string | undefined }): CommandFiles {
  const seen = new Map<string, string>();
  return {
    seen(plugins) {
      for (const plugin of plugins) {
        seen.delete(plugin.name);
        seen.set(plugin.name, plugin.path);
      }
    },
    async find(name, at) {
      const own = options.harnessPlugin?.();
      const ownName = own === undefined ? null : ((await readJson(path.join(own, '.claude-plugin', 'plugin.json')))?.['name'] ?? 'harness');
      const plugins = [
        ...[...seen].reverse().map(([plugin, folder]) => ({ name: plugin, path: folder })),
        ...(own === undefined || typeof ownName !== 'string' ? [] : [{ name: ownName, path: own }]),
        ...(await installedPlugins(options.claudeFolder)),
      ];
      return findCommandFile(name, { claudeFolder: options.claudeFolder, ...(options.managedFolder === undefined ? {} : { managedFolder: options.managedFolder }), cwd: at.cwd, added: at.added, plugins });
    },
  };
}
