import fs from 'node:fs';
import path from 'node:path';

export async function startFolder(wanted: string | null, last: string | null, exists: (folder: string) => Promise<boolean>): Promise<string | undefined> {
  for (const from of [wanted, last]) {
    if (from === null || from.trim() === '' || !path.win32.isAbsolute(from.trim())) continue;
    let folder = path.win32.resolve(from.trim());
    while (!(await exists(folder))) {
      const parent = path.win32.dirname(folder);
      if (parent === folder) break;
      folder = parent;
    }
    if (await exists(folder)) return folder;
  }
  return undefined;
}

const waitMs = 2_000;

const isThere = (folder: string): Promise<boolean> => fs.promises.access(folder).then(() => true, () => false);

export const dialogStart = (wanted: string | null, last: string | null = null): Promise<string | undefined> => Promise.race([startFolder(wanted, last, isThere), new Promise<undefined>((resolve) => void setTimeout(resolve, waitMs))]);

export function folderPicks(file: string): { start(wanted: string | null): Promise<string | undefined>; picked(folder: string): void } {
  const last = (): string | null => {
    try {
      return fs.readFileSync(file, 'utf8').trim() || null;
    } catch {
      return null;
    }
  };
  return {
    start: (wanted) => dialogStart(wanted, last()),
    picked(folder) {
      try {
        fs.writeFileSync(file, folder);
      } catch {}
    },
  };
}
