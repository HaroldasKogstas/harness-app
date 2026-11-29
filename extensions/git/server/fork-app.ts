import fs from 'node:fs/promises';
import path from 'node:path';

export type ForkAppRepo = { path: string; name: string };

const record = (value: unknown): Record<string, unknown> | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null);

export function forkAppSettingsFile(localAppData: string): string {
  return path.join(localAppData, 'Fork', 'settings.json');
}

export function parseForkAppSettings(text: string): ForkAppRepo[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    return [];
  }
  const workspaces = record(record(parsed)?.['Workspaces']);
  const all = workspaces?.['All'];
  if (!Array.isArray(all)) return [];
  const active = workspaces?.['ActiveWorkspace'];
  const workspace = all.map(record).find((item) => item !== null && item['Name'] === active);
  const repositories = workspace?.['Repositories'];
  if (!Array.isArray(repositories)) return [];
  const seen = new Set<string>();
  return repositories.flatMap((item) => {
    if (typeof item !== 'string' || item.trim() === '' || !path.win32.isAbsolute(item)) return [];
    const folder = path.win32.normalize(item.trim()).replace(/[\\/]+$/, '');
    const key = folder.toLowerCase();
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ path: folder, name: path.win32.basename(folder) || folder }];
  });
}

export async function forkAppRepos(localAppData: string): Promise<ForkAppRepo[]> {
  try {
    return parseForkAppSettings(await fs.readFile(forkAppSettingsFile(localAppData), { encoding: 'utf8', flag: 'r' }));
  } catch {
    return [];
  }
}
