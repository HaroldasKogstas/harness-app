import fs from 'node:fs';
import path from 'node:path';

const projectName = (folder: string): string => folder.replace(/[^a-zA-Z0-9]/g, '-');

export function scratchSessionFolder(claudeFolder: string, scratchRoot: string, scratch: string): string {
  const inside = path.relative(scratchRoot, scratch);
  const unique = path.basename(scratchRoot);
  if (!/^harness-[a-z-]+-[A-Za-z0-9]{6}$/.test(unique) || inside.startsWith('..') || path.isAbsolute(inside) || !projectName(scratch).includes(projectName(unique))) {
    throw new Error(`${scratch} is not a scratch folder in the mkdtemp folder ${scratchRoot}.`);
  }
  return path.join(claudeFolder, 'projects', projectName(scratch));
}

export function removeScratchSessions(claudeFolder: string, scratchRoot: string, scratches: readonly string[]): void {
  for (const scratch of scratches) fs.rmSync(scratchSessionFolder(claudeFolder, scratchRoot, scratch), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
