import fs from 'node:fs';
import path from 'node:path';

export type FolderEvent = (event: string, name: string | null) => void;

const most = 200;

export function watchFolder(folder: string, recursive: boolean, onEvent: FolderEvent, onEnd: () => void): () => void {
  let ended = false;
  const watcher = fs.watch(folder, { recursive }, (event, name) => {
    if (ended) return;
    if (name !== null && path.isAbsolute(name)) end();
    else onEvent(event, name);
  });
  const end = (): void => {
    if (ended) return;
    ended = true;
    watcher.close();
    onEnd();
  };
  watcher.on('error', end);
  return () => {
    ended = true;
    watcher.close();
  };
}

function foldersIn(folder: string): string[] {
  try {
    return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? [entry.name] : []));
  } catch {
    return [];
  }
}

function isFolder(place: string): boolean {
  try {
    return fs.statSync(place).isDirectory();
  } catch {
    return false;
  }
}

export function watchTree(root: string, skipped: readonly string[], onEvent: FolderEvent, onEnd: () => void): () => void {
  const skips = skipped.map((item) => path.normalize(item).toLowerCase());
  const watches = new Map<string, () => void>();
  const keyOf = (place: string): string => place.toLowerCase();

  const drop = (place: string): void => {
    for (const [key, stop] of [...watches]) {
      if (key !== keyOf(place) && !key.startsWith(keyOf(place) + path.sep)) continue;
      watches.delete(key);
      stop();
    }
  };
  const inside = (place: string, name: string): string => (place === '' ? name : path.join(place, name));
  const holdsSkip = (place: string): boolean => skips.some((item) => item.startsWith(keyOf(place) + path.sep));

  const add = (place: string): void => {
    const key = keyOf(place);
    if (skips.includes(key) || watches.has(key)) return;
    try {
      if (holdsSkip(place)) openOne(place, () => watches.delete(key));
      else watches.set(key, watchFolder(path.join(root, place), true, (event, name) => onEvent(event, name === null ? null : path.join(place, name)), () => watches.delete(key)));
    } catch {}
  };

  const openOne = (place: string, ended: () => void): void => {
    const stop = watchFolder(
      path.join(root, place),
      false,
      (event, name) => {
        if (name !== null && event === 'rename') {
          const changed = inside(place, name);
          drop(changed);
          if (isFolder(path.join(root, changed))) add(changed);
        }
        if (name === null) for (const folder of foldersIn(path.join(root, place))) add(inside(place, folder));
        onEvent(event, name === null ? null : inside(place, name));
      },
      ended,
    );
    watches.set(keyOf(place), stop);
    for (const folder of foldersIn(path.join(root, place))) add(inside(place, folder));
  };

  const close = (): void => {
    for (const stop of watches.values()) stop();
    watches.clear();
  };
  const end = (): void => {
    close();
    onEnd();
  };
  if (foldersIn(root).length > most) watches.set('', watchFolder(root, true, onEvent, end));
  else openOne('', end);
  return close;
}
