import fs from 'node:fs';
import path from 'node:path';

export function startFolder(wanted: string | null, last: string | null, exists: (folder: string) => boolean): string | undefined {
  for (const from of [wanted, last]) {
    if (from === null || from.trim() === '' || !path.win32.isAbsolute(from.trim())) continue;
    let folder = path.win32.resolve(from.trim());
    while (!exists(folder)) {
      const parent = path.win32.dirname(folder);
      if (parent === folder) break;
      folder = parent;
    }
    if (exists(folder)) return folder;
  }
  return undefined;
}

export function folderPicks(file: string): { start(wanted: string | null): string | undefined; picked(folder: string): void } {
  const last = (): string | null => {
    try {
      return fs.readFileSync(file, 'utf8').trim() || null;
    } catch {
      return null;
    }
  };
  return {
    start: (wanted) => startFolder(wanted, last(), fs.existsSync),
    picked(folder) {
      try {
        fs.writeFileSync(file, folder);
      } catch {}
    },
  };
}
