import { remote, windowId } from './bridge.ts';
import type { SizeSet } from './resize.tsx';

type Place = 'sidebar' | 'rail' | 'split-rail';

const key = `harness.sizes.${remote?.view === 'session' ? 'remote-session' : windowId}`;

function read(): Partial<Record<Place, SizeSet>> {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<Record<Place, SizeSet>>;
  } catch {
    return {};
  }
}

let sets = read();

export const sizeSetIn = (place: Place): SizeSet | undefined => sets[place];

export function keepSizeSet(place: Place, size: number | null, space: number | null): void {
  sets = { ...sets, [place]: size === null || space === null ? undefined : { size, space } };
  try {
    localStorage.setItem(key, JSON.stringify(sets));
  } catch {}
}
