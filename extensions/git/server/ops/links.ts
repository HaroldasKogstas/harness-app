import fs from 'node:fs';
import path from 'node:path';

export type Link = { path: string; target: string | null };

const atOnce = 64;
const inside = (file: string, top: string): boolean => `${file}${path.sep}`.toLowerCase().startsWith(`${top}${path.sep}`.toLowerCase());
const targetOf = (link: string): Promise<string | null> => fs.promises.readlink(link).catch(() => null);

async function leadsOut(full: string, base: string): Promise<boolean> {
  const real = await fs.promises.realpath(full).catch(() => null);
  if (real === null) return true;
  return !inside(real, base) && (await fs.promises.stat(real).catch(() => null))?.isFile() !== true;
}

export async function linksOut(top: string): Promise<Link[]> {
  const base = await fs.promises.realpath(top).catch(() => null);
  if (base === null) return [];
  const found: Link[] = [];
  let level = [top];
  while (level.length > 0) {
    const next: string[] = [];
    const read = async (folder: string): Promise<void> => {
      for (const row of await fs.promises.readdir(folder, { withFileTypes: true }).catch(() => [])) {
        const full = path.join(folder, row.name);
        if (!row.isSymbolicLink()) {
          if (row.isDirectory()) next.push(full);
          continue;
        }
        const target = await targetOf(full);
        if (target === null && (await fs.promises.lstat(full).catch(() => null))?.isDirectory() !== true) continue;
        if (await leadsOut(full, base)) found.push({ path: full, target });
        else if (target === null) next.push(full);
      }
    };
    for (let at = 0; at < level.length; at += atOnce) await Promise.all(level.slice(at, at + atOnce).map(read));
    level = next;
  }
  return found;
}

export async function linksAt(top: string, files: readonly string[]): Promise<Link[]> {
  const found: Link[] = [];
  const read = async (file: string): Promise<void> => {
    const full = path.join(top, file);
    if ((await fs.promises.lstat(full).catch(() => null))?.isSymbolicLink() !== true || (await fs.promises.stat(full).catch(() => null))?.isFile() === true) return;
    found.push({ path: full, target: await targetOf(full) });
  };
  for (let at = 0; at < files.length; at += atOnce) await Promise.all(files.slice(at, at + atOnce).map(read));
  return found;
}

export async function withoutLinks<T>(links: readonly Link[], act: () => Promise<T>, went: (result: T) => boolean): Promise<T> {
  const dropped: Array<{ path: string; target: string }> = [];
  let gone = false;
  try {
    for (const { path: link, target } of links) {
      if (target === null) throw new Error(`${link} leads to another drive. Take it out of the folder first. Nothing was changed.`);
      if (!path.isAbsolute(target)) continue;
      await fs.promises.unlink(link).catch(() => {
        throw new Error(`${link} is a link to ${target}, and Windows does not remove the link. Nothing was changed.`);
      });
      dropped.push({ path: link, target });
    }
    const result = await act();
    gone = went(result);
    return result;
  } finally {
    if (!gone) for (const link of dropped) await fs.promises.symlink(link.target, link.path, 'junction').catch(() => undefined);
  }
}

export async function behindLinks(top: string, files: readonly string[]): Promise<Map<string, string>> {
  const known = new Map<string, Promise<string | null>>();
  const linkOf = (folder: string): Promise<string | null> => {
    if (folder === '.') return Promise.resolve(null);
    const asked = known.get(folder);
    if (asked !== undefined) return asked;
    const answer = linkOf(path.posix.dirname(folder)).then(async (above) => above ?? ((await fs.promises.lstat(path.join(top, folder)).catch(() => null))?.isSymbolicLink() === true ? folder : null));
    known.set(folder, answer);
    return answer;
  };
  const found = new Map<string, string>();
  await Promise.all(
    files.map(async (file) => {
      const link = await linkOf(file.endsWith('/') ? file.slice(0, -1) : path.posix.dirname(file));
      if (link !== null) found.set(file, link);
    }),
  );
  return found;
}
