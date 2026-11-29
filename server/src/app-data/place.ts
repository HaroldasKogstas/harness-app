import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function folders(parent: string): string[] {
  try {
    return fs
      .readdirSync(parent, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

function left(place: string): boolean {
  try {
    return fs.readdirSync(place).some((name) => name.startsWith('.user-data-left.'));
  } catch {
    return false;
  }
}

const holdsRecords = (place: string): boolean => fs.statSync(path.join(place, 'claude-code-sessions'), { throwIfNoEntry: false })?.isDirectory() === true;

export function appDataFolder(env: Record<string, string | undefined>): string | null {
  const local = env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
  const roaming = env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming');
  const data = path.join(local, 'Claude-Data');
  const packages = path.join(local, 'Packages');
  const places = [
    ...folders(data).map((name) => path.join(data, name)),
    ...folders(packages)
      .filter((name) => name.startsWith('Claude_'))
      .map((name) => path.join(packages, name, 'LocalCache', 'Roaming', 'Claude')),
    path.join(roaming, 'Claude'),
  ];
  return places.find((place) => !left(place) && holdsRecords(place)) ?? null;
}
