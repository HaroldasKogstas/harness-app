import path from 'node:path';
import type { Git } from '@harness/extension-api';

type Read = { at: number; value: Promise<unknown> };

type Place = { listeners: Set<() => void>; stop: (() => void) | null; reads: Map<string, Read> };

export function gitService(git: Git, maxAgeMs = 5000): Git {
  const places = new Map<string, Place>();
  const keyOf = (folder: string): string => path.resolve(folder).toLowerCase();
  const placeOf = (folder: string): Place => {
    const known = places.get(keyOf(folder));
    if (known !== undefined) return known;
    const place: Place = { listeners: new Set(), stop: null, reads: new Map() };
    places.set(keyOf(folder), place);
    return place;
  };
  const forget = (folder: string, place: Place): void => {
    if (place.listeners.size === 0 && place.reads.size === 0 && places.get(keyOf(folder)) === place) places.delete(keyOf(folder));
  };

  function cached<T>(folder: string, name: string, read: () => Promise<T>): Promise<T> {
    const place = placeOf(folder);
    const known = place.reads.get(name);
    if (known !== undefined && (place.stop !== null || Date.now() - known.at < maxAgeMs)) return known.value as Promise<T>;
    const entry: Read = { at: Date.now(), value: read() };
    place.reads.set(name, entry);
    if (place.stop === null) {
      setTimeout(() => {
        if (place.stop === null && place.reads.get(name) === entry) place.reads.delete(name);
        forget(folder, place);
      }, maxAgeMs).unref();
    }
    return entry.value as Promise<T>;
  }

  return {
    facts: (folder) => cached(folder, 'facts', () => git.facts(folder)),
    diff: (folder, kind) => cached(folder, kind, () => git.diff(folder, kind)),
    watch(folder, listener) {
      const place = placeOf(folder);
      const own = (): void => listener();
      place.listeners.add(own);
      place.stop ??= git.watch(folder, () => {
        place.reads.clear();
        for (const each of [...place.listeners]) each();
      });
      return () => {
        if (!place.listeners.delete(own) || place.listeners.size > 0) return;
        place.stop?.();
        place.stop = null;
        place.reads.clear();
        forget(folder, place);
      };
    },
  };
}
