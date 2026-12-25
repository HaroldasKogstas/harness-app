import fsp from 'node:fs/promises';
import path from 'node:path';

export type ReadHandle = Pick<fsp.FileHandle, 'close'> & { read(buffer: Buffer, offset: number, length: number, position: number): Promise<{ bytesRead: number }> };

type MemoryFile = { name: string; data: Buffer; size: number; mtimeMs: number };

const files = new Map<string, MemoryFile>();

const keyOf = (file: string): string => path.normalize(file).toLowerCase();

export function appendMemoryFile(file: string, text: string): { from: number; to: number } {
  const added = Buffer.from(text, 'utf8');
  const kept = files.get(keyOf(file)) ?? { name: path.basename(file), data: Buffer.alloc(0), size: 0, mtimeMs: 0 };
  const from = kept.size;
  if (from + added.length > kept.data.length) {
    const grown = Buffer.alloc(Math.max(4096, (from + added.length) * 2));
    kept.data.copy(grown, 0, 0, from);
    kept.data = grown;
  }
  added.copy(kept.data, from);
  kept.size = from + added.length;
  kept.mtimeMs = Math.max(Date.now(), kept.mtimeMs + 1);
  files.set(keyOf(file), kept);
  return { from, to: kept.size };
}

export function setMemoryFile(file: string, text: string): void {
  const data = Buffer.from(text, 'utf8');
  files.set(keyOf(file), { name: path.basename(file), data, size: data.length, mtimeMs: Math.max(Date.now(), (files.get(keyOf(file))?.mtimeMs ?? 0) + 1) });
}

export function removeMemoryFiles(folder: string): void {
  const start = `${keyOf(folder)}${path.sep}`;
  for (const key of files.keys()) if (key.startsWith(start)) files.delete(key);
}

export const isMemoryFile = (file: string): boolean => files.has(keyOf(file));

export async function openRead(file: string): Promise<ReadHandle> {
  const kept = files.get(keyOf(file));
  if (kept === undefined) return fsp.open(file, 'r');
  return {
    read: async (buffer, offset, length, position) => ({ bytesRead: kept.data.copy(buffer, offset, position, Math.min(position + length, kept.size)) }),
    close: async () => {},
  };
}

export async function statRead(file: string): Promise<{ size: number; mtimeMs: number }> {
  const kept = files.get(keyOf(file));
  return kept === undefined ? fsp.stat(file) : { size: kept.size, mtimeMs: kept.mtimeMs };
}

export async function folderNames(folder: string): Promise<string[]> {
  const start = `${keyOf(folder)}${path.sep}`;
  const own = [...files].flatMap(([key, file]) => (key.startsWith(start) && !key.slice(start.length).includes(path.sep) ? [file.name] : []));
  return own.length > 0 ? own : fsp.readdir(folder);
}

export function memoryText(file: string): string {
  const kept = files.get(keyOf(file));
  return kept === undefined ? '' : kept.data.toString('utf8', 0, kept.size);
}

export const readText = async (file: string): Promise<string> => (isMemoryFile(file) ? memoryText(file) : fsp.readFile(file, 'utf8'));
