import fs from 'node:fs';
import path from 'node:path';
import { replaceFile } from '@harness/protocol/files';
import { commandFolder, type SlashCommand } from '@harness/protocol/slash';
import { callEach } from './listeners.ts';

export type CommandList = {
  set(folder: string, commands: readonly SlashCommand[], from?: 'session' | 'incognito'): void;
  hide(folder: string): void;
  all(): SlashCommand[];
  folders(): Record<string, SlashCommand[]>;
  has(folder: string): boolean;
  subscribe(listener: (commands: SlashCommand[], folder: string) => void): () => void;
};

const fileName = 'engine-commands.json';
const foldersFileName = 'engine-folder-commands.json';
const keptFolders = 20;

function rowsOf(rows: unknown): SlashCommand[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row: Partial<SlashCommand> | null) => (typeof row?.name === 'string' ? [{ name: row.name, description: String(row.description ?? ''), argumentHint: String(row.argumentHint ?? ''), ...(row.builtin === true ? { builtin: true } : {}) }] : []));
}

function read(file: string | null): unknown {
  if (file === null) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function write(file: string | null, value: unknown): void {
  if (file === null) return;
  try {
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(value)}\n`);
    replaceFile(temp, file);
  } catch {}
}

export function createCommandList(dataDir?: string): CommandList {
  const file = dataDir === undefined ? null : path.join(dataDir, fileName);
  const foldersFile = dataDir === undefined ? null : path.join(dataDir, foldersFileName);
  let commands = rowsOf(read(file));
  const stored = read(foldersFile);
  const byFolder = new Map(stored !== null && typeof stored === 'object' && !Array.isArray(stored) ? Object.entries(stored).map(([key, rows]) => [key, rowsOf(rows)] as const) : []);
  const hidden = new Set<string>();
  const listeners = new Set<(commands: SlashCommand[], folder: string) => void>();
  const save = (): void => {
    write(file, commands);
    write(foldersFile, Object.fromEntries([...byFolder].filter(([key]) => !hidden.has(key))));
  };
  return {
    set(folder, next, from) {
      const key = commandFolder(folder);
      if (from === 'session') hidden.delete(key);
      if (from === 'incognito' && !hidden.has(key)) {
        if (byFolder.has(key)) return;
        hidden.add(key);
      }
      const rows = rowsOf(next);
      byFolder.delete(key);
      byFolder.set(key, rows);
      for (const old of byFolder.keys()) if (byFolder.size > keptFolders) byFolder.delete(old);
      if (!hidden.has(key)) {
        commands = rows;
        save();
      }
      callEach(listeners, [rows, key]);
    },
    hide(folder) {
      const key = commandFolder(folder);
      if (hidden.has(key)) return;
      hidden.add(key);
      if (!byFolder.has(key)) return;
      commands = [...byFolder].findLast(([other]) => !hidden.has(other))?.[1] ?? [];
      save();
    },
    all: () => commands,
    folders: () => Object.fromEntries(byFolder),
    has: (folder) => byFolder.has(commandFolder(folder)),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
