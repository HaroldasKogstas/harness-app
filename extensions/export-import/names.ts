import os from 'node:os';
import path from 'node:path';

const two = (value: number): string => String(value).padStart(2, '0');

export function cliName(firstPrompt: string, now: Date): string {
  const stamp = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
  const slug = firstPrompt
    .slice(0, 50)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${stamp}${slug === '' ? '' : `-${slug}`}.md`;
}

export function exportPath(name: string, folder: string, home = os.homedir()): string {
  const trimmed = name.trim();
  const expanded = trimmed === '~' ? home : /^~[\\/]/.test(trimmed) ? path.join(home, trimmed.slice(2)) : trimmed;
  const full = path.isAbsolute(expanded) ? path.normalize(expanded) : path.join(folder, expanded);
  const inside = path.relative(folder, full);
  if (!path.isAbsolute(expanded) && (inside === '..' || inside.startsWith(`..${path.sep}`))) throw new Error(`The name ${trimmed} leaves the Session folder.`);
  const target = path.extname(full) === '' ? `${full}.md` : full;
  if (!['.md', '.txt'].includes(path.extname(target).toLowerCase())) throw new Error(`The export writes only a .md or .txt file, not ${path.basename(target)}.`);
  return target;
}

export function fileName(name: string): string {
  const safe = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  return safe === '' ? 'Session' : safe.slice(0, 120);
}
