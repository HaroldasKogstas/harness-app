import fs from 'node:fs';
import fsp from 'node:fs/promises';
import type { DiskFile } from './changes.ts';

const readsAtOnce = 8;

const contentOf = (data: Buffer): DiskFile => (data.includes(0) ? { binary: data.length } : { text: data.toString('utf8') });

export function diskFile(file: string): DiskFile {
  let data: Buffer;
  try {
    data = fs.readFileSync(file);
  } catch {
    return null;
  }
  return contentOf(data);
}

export function diskStamp(file: string): string {
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  return stat === undefined ? '' : `${stat.size}:${stat.mtimeMs}`;
}

export async function diskFiles(files: Iterable<string>): Promise<(file: string) => DiskFile> {
  const read = new Map<string, DiskFile>();
  const waiting = new Set(files).values();
  const next = async (): Promise<void> => {
    for (const file of waiting) read.set(file, await fsp.readFile(file).then(contentOf, () => null));
  };
  await Promise.all(Array.from({ length: readsAtOnce }, next));
  return (file) => read.get(file) ?? null;
}
