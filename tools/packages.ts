import fs from 'node:fs';
import path from 'node:path';

type Entry = { version?: string; link?: boolean; os?: string[]; cpu?: string[]; optional?: boolean };

const entriesOf = (file: string): Record<string, Entry> => {
  try {
    return (JSON.parse(fs.readFileSync(file, 'utf8')) as { packages?: Record<string, Entry> }).packages ?? {};
  } catch {
    return {};
  }
};

const fits = (allowed: string[] | undefined, own: string): boolean => allowed === undefined || allowed.includes(own);

export function stalePackages(checkout: string): string[] {
  const installed = entriesOf(path.join(checkout, 'node_modules', '.package-lock.json'));
  return Object.entries(entriesOf(path.join(checkout, 'package-lock.json')))
    .filter(([key, entry]) => key.includes('node_modules/') && entry.link !== true && fits(entry.os, process.platform) && fits(entry.cpu, process.arch))
    .filter(([key, entry]) => installed[key]?.version !== entry.version)
    .map(([key, entry]) => `${key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length)} ${entry.version}`);
}

export function packagesHint(checkout: string): string | null {
  const stale = stalePackages(checkout);
  if (stale.length === 0) return null;
  const names = `${stale.slice(0, 5).join(', ')}${stale.length > 5 ? `, and ${stale.length - 5} more` : ''}`;
  return `node_modules does not match package-lock.json (${names}). Run npm install in ${checkout}, then try again.`;
}
