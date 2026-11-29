import fs from 'node:fs';
import path from 'node:path';
import type { HarnessDataPart } from '@harness/extension-api';

export const harnessDataParts: ReadonlyArray<{ part: HarnessDataPart; paths: readonly string[] }> = [
  { part: 'side-store', paths: ['side-store.db', 'side-store.db-wal', 'side-store.db-shm', 'side-store-copies'] },
  { part: 'search-index', paths: ['search-index.db', 'search-index.db-wal', 'search-index.db-shm'] },
  { part: 'builds', paths: ['builds'] },
  { part: 'copies', paths: ['engines', 'runtime'] },
  { part: 'terminal-output', paths: ['terminal-output'] },
  { part: 'attachments', paths: ['attachments'] },
  { part: 'logs', paths: ['logs'] },
];

export async function sizeOf(target: string): Promise<number> {
  const stat = await fs.promises.lstat(target).catch(() => null);
  if (stat === null || stat.isSymbolicLink()) return 0;
  if (!stat.isDirectory()) return stat.size;
  const entries = await fs.promises.readdir(target).catch(() => []);
  let size = 0;
  for (const entry of entries) size += await sizeOf(path.join(target, entry));
  return size;
}

export async function harnessDataSizes(dataDir: string): Promise<Array<{ part: HarnessDataPart; size: number }>> {
  const sizes = [];
  for (const { part, paths } of harnessDataParts) {
    let size = 0;
    for (const item of paths) size += await sizeOf(path.join(dataDir, item));
    sizes.push({ part, size });
  }
  return sizes;
}
