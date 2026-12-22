import fs from 'node:fs';
import path from 'node:path';

export type Place = { folder: string; project: string; worktree: string | null };

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function gonePlace(folder: string): Place {
  for (let at = path.dirname(folder); ; at = path.dirname(at)) {
    if (fs.existsSync(path.join(at, '.git'))) return { folder, project: placeOf(at).project, worktree: null };
    if (path.dirname(at) === at) return { folder, project: folder, worktree: null };
  }
}

export const projectOf = (folder: string): string => (fs.existsSync(path.join(folder, '.git')) ? placeOf(folder) : gonePlace(folder)).project;

export function placeOf(folder: string): Place {
  if (!fs.existsSync(folder)) return gonePlace(folder);
  const own: Place = { folder, project: folder, worktree: null };
  const dotGit = readText(path.join(folder, '.git'));
  const gitdir = dotGit === null ? undefined : /^gitdir:\s*(.+?)\s*$/m.exec(dotGit)?.[1];
  if (gitdir === undefined) return own;
  const linked = path.resolve(folder, gitdir);
  const common = readText(path.join(linked, 'commondir'));
  if (common === null) return own;
  const commonDir = path.resolve(linked, common.trim());
  return { folder, project: path.basename(commonDir).toLowerCase() === '.git' ? path.dirname(commonDir) : commonDir, worktree: folder };
}
