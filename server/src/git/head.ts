import fs from 'node:fs/promises';
import path from 'node:path';

const read = (file: string): Promise<string | null> => fs.readFile(file, 'utf8').then((text) => text.trim(), () => null);

async function gitFolderOf(folder: string): Promise<string | null> {
  for (let at = path.resolve(folder); ; at = path.dirname(at)) {
    const place = path.join(at, '.git');
    const stat = await fs.stat(place).catch(() => null);
    if (stat?.isDirectory() === true) return place;
    if (stat?.isFile() === true) {
      const to = /^gitdir:\s*(.+)$/m.exec((await read(place)) ?? '')?.[1];
      return to === undefined ? null : path.resolve(at, to.trim());
    }
    if (path.dirname(at) === at) return null;
  }
}

export async function headText(folder: string): Promise<string | null> {
  const own = await gitFolderOf(folder);
  const head = own === null ? null : await read(path.join(own, 'HEAD'));
  if (own === null || head === null) return null;
  const ref = /^ref:\s*(refs\/heads\/(.+))$/.exec(head);
  if (ref === null) return /^[0-9a-f]{40,}$/.test(head) ? `detached at ${head.slice(0, 7)}` : null;
  const [, full = '', name = ''] = ref;
  const shared = path.resolve(own, (await read(path.join(own, 'commondir'))) ?? '.');
  const born = (await read(path.join(shared, full))) !== null || (await read(path.join(shared, 'packed-refs')))?.split(/\r?\n/).some((line) => line.endsWith(` ${full}`)) === true;
  return born ? name : 'no commits yet';
}
