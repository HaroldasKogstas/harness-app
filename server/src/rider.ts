import fs from 'node:fs';
import path from 'node:path';

const subfolders = (folder: string): string[] => {
  try {
    return fs
      .readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(folder, entry.name));
  } catch {
    return [];
  }
};

function versionOf(root: string): number[] {
  let text = path.basename(root);
  try {
    const info = JSON.parse(fs.readFileSync(path.join(root, 'product-info.json'), 'utf8')) as { version?: unknown };
    if (typeof info.version === 'string') text = info.version;
  } catch {}
  return (/\d+(?:\.\d+)*/.exec(text)?.[0] ?? '0').split('.').map(Number);
}

function newer(a: number[], b: number[]): boolean {
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    const diff = (a[index] ?? 0) - (b[index] ?? 0);
    if (diff !== 0) return diff > 0;
  }
  return false;
}

export function findRider(places: { programFiles: readonly string[]; localAppData: string }): string | null {
  const roots = [
    ...places.programFiles.flatMap((folder) => subfolders(path.join(folder, 'JetBrains'))),
    ...subfolders(path.join(places.localAppData, 'JetBrains', 'Toolbox', 'apps', 'Rider')).flatMap(subfolders),
    ...subfolders(path.join(places.localAppData, 'Programs')),
  ].filter((root) => fs.existsSync(path.join(root, 'bin', 'rider64.exe')));
  let best: { root: string; version: number[] } | null = null;
  for (const root of roots) {
    const version = versionOf(root);
    if (best === null || newer(version, best.version)) best = { root, version };
  }
  return best === null ? null : path.join(best.root, 'bin', 'rider64.exe');
}
