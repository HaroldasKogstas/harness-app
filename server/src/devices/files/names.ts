import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { numbered } from '@harness/protocol/phone-files';

const nameLimit = 200;

const pathLimit = 250;

const shortest = 40;

const badChars = /[<>:"/\\|?*\u0000-\u001f\u007f-\u009f]/g;

const hiddenChars = /[\u200b-\u200f\u202a-\u202e\u2028\u2029\u2060-\u2069\ufeff]/g;

const deviceName = /^(con|prn|aux|nul|clock\$|conin\$|conout\$|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])$/i;

const trimmed = (text: string): string => text.replace(/^ +/, '').replace(/[. ]+$/, '');

function shortened(name: string, limit: number): string {
  if (name.length <= limit) return name;
  const dot = name.lastIndexOf('.');
  const ending = dot > 0 && name.length - dot <= 16 ? name.slice(dot) : '';
  const base = name.slice(0, limit - ending.length);
  return `${trimmed(/[\ud800-\udbff]$/.test(base) ? base.slice(0, -1) : base)}${ending}`;
}

export function cleanName(name: string, folder = ''): string {
  const plain = trimmed(name.replace(hiddenChars, '').replace(badChars, '_'));
  const safe = plain === '' ? '_' : deviceName.test(plain.split('.')[0]?.trimEnd() ?? '') ? `_${plain}` : plain;
  return shortened(safe, Math.max(shortest, Math.min(nameLimit, pathLimit - folder.length)));
}

export function childOf(folder: string, name: string): string {
  const child = path.join(folder, name);
  if (path.dirname(child) !== path.resolve(folder) || path.basename(child) !== name) throw new Error('The name leaves the folder.');
  return child;
}

const isTaken = (error: unknown): boolean => ['EEXIST', 'EISDIR'].includes((error as NodeJS.ErrnoException).code ?? '');

const triesLimit = 10_000;

export async function claimFile(folder: string, name: string): Promise<string> {
  const clean = cleanName(name, folder);
  for (let count = 1; count <= triesLimit; count++) {
    const file = childOf(folder, numbered(clean, count));
    try {
      await (await fs.promises.open(file, 'wx')).close();
      return file;
    } catch (error) {
      if (!isTaken(error)) throw error;
    }
  }
  throw new Error('The folder has too many files with this name.');
}

export async function claimFolder(folder: string, name: string): Promise<string> {
  const clean = cleanName(name, folder);
  for (let count = 1; count <= triesLimit; count++) {
    const made = childOf(folder, numbered(clean, count, true));
    try {
      await fs.promises.mkdir(made);
      return made;
    } catch (error) {
      if (!isTaken(error)) throw error;
    }
  }
  throw new Error('The folder has too many folders with this name.');
}

const partName = /^~harness-([0-9a-f]{32})-[0-9a-f]{8}\.part$/;

export const partFile = (folder: string, transfer: string): string => path.join(folder, `~harness-${transfer}-${randomBytes(4).toString('hex')}.part`);

export async function removeParts(folder: string, transfer: string): Promise<void> {
  for (const name of await fs.promises.readdir(folder).catch(() => [])) if (partName.exec(name)?.[1] === transfer) await fs.promises.rm(path.join(folder, name), { force: true });
}
