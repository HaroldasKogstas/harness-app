import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { programOf, type Command, type StartProgram } from '../session-actions.ts';

export type DiffSide = { text: string } | { file: string };

export const diffTempDir = (dataDir: string): string => path.join(dataDir, 'tmp', 'diff');

export function emptyDiffTemp(dataDir: string): void {
  const folder = diffTempDir(dataDir);
  if (!fs.existsSync(folder)) return;
  for (const entry of fs.readdirSync(folder, { recursive: true, withFileTypes: true })) if (entry.isFile()) fs.chmodSync(path.join(entry.parentPath, entry.name), 0o666);
  fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

function copyOf(dataDir: string, name: string, side: DiffSide, label: string): string {
  if ('file' in side) return side.file;
  const folder = path.join(diffTempDir(dataDir), randomUUID());
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `${label} ${path.basename(name)}`);
  fs.writeFileSync(file, side.text);
  fs.chmodSync(file, 0o444);
  return file;
}

export function riderDiffArgs(dataDir: string, name: string, left: DiffSide, right: DiffSide): string[] {
  return ['diff', copyOf(dataDir, name, left, 'old'), copyOf(dataDir, name, right, 'new')];
}

export const noRider = 'No rider64.exe found. Set the Rider path in the General section of the Settings page.';

export function openRiderDiff(rider: Command | null, dataDir: string, name: string, left: DiffSide, right: DiffSide, env: Record<string, string>, start: StartProgram): Promise<string | null> {
  if (rider === null) return Promise.resolve(noRider);
  return start(programOf(rider, riderDiffArgs(dataDir, name, left, right), { env, label: 'Rider', checkCode: false }));
}
