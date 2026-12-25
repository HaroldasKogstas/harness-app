import { createContext, use, useEffect, useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from 'react';
import type { PageState } from '../../shared.ts';
import type { Target } from '../Details.tsx';
import type { RegionProps } from '../Page.tsx';

export type LocalSide = 'unstaged' | 'staged';

export type Screen = { kind: 'commit'; target: Target } | { kind: 'local'; side: LocalSide; path: string } | { kind: 'file'; target: Target; path: string } | { kind: 'conflict'; path: string } | { kind: 'tree'; rev: string; path: string; file: boolean } | { kind: 'history'; path: string; from: string | null; lines: readonly [number, number] | null; folder: boolean } | { kind: 'blame'; path: string; rev: string };

export type Placed = Screen & { id: number };

export type ScreenProps<K extends Screen['kind']> = { region: RegionProps; screen: Extract<Placed, { kind: K }> };

type Left = Pick<PageState, 'name' | 'view'>;

type Stand = { repo: string | null; screens: readonly Placed[]; branches: boolean; first: boolean; from: (Stand & Left) | null };

type Place = Stand & { again: number };

const fresh = (repo: string | null, first = false, from: Stand['from'] = null): Stand => ({ repo, screens: [], branches: false, first, from });

let place: Place = { ...fresh(null), again: 0 };
let count = 0;

const listeners = new Set<() => void>();

function set(patch: Partial<Place>): void {
  place = { ...place, ...patch };
  for (const listener of [...listeners]) listener();
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const usePlace = (): Place => useSyncExternalStore(subscribe, () => place);

let awaited: Stand | null = null;

function go(stand: Stand): void {
  awaited = stand;
  set(stand);
}

export const goToRepo = (repo: string | null, first = false): void => go(fresh(repo, first));

export function leaveRepo(left: Left, repo: string): void {
  const { again: _, ...stand } = place;
  go(stand.from?.repo === repo ? stand.from : fresh(repo, false, { ...stand, ...left }));
}

export function followPage(repo: string | null): void {
  const reached = awaited?.repo === repo ? awaited : null;
  if (reached !== null) awaited = null;
  set(reached ?? fresh(repo));
}

export const goToList = (): void => set({ screens: [], branches: false, first: false, from: null });

export const goHome = (branches = place.branches): void => set({ screens: [], branches });

export const tapAgain = (): void => set({ again: place.again + 1 });

export function push(screen: Screen): void {
  set({ screens: [...place.screens, { ...screen, id: ++count }] });
}

export function swap(id: number, screen: Screen): void {
  set({ screens: place.screens.map((item) => (item.id === id ? { ...screen, id } : item)) });
}

export function pop(id?: number): void {
  const at = id === undefined ? place.screens.length - 1 : place.screens.findIndex((item) => item.id === id);
  if (at >= 0) set({ screens: place.screens.slice(0, at) });
}

const views = new Map<string, 'changes' | 'commits'>();

export const keepView = (repo: string, view: 'changes' | 'commits'): void => void views.set(repo, view);

export const firstView = (repo: string, dirty: boolean): 'changes' | 'commits' => views.get(repo) ?? (dirty ? 'changes' : 'commits');

export const viewOf = ({ phone }: RegionProps, opened: { repo: string; dirty?: boolean | undefined }): 'changes' | 'commits' => (phone === true ? firstView(opened.repo, opened.dirty ?? true) : 'commits');

export const Top = createContext(true);

export const useTop = (): boolean => use(Top);

const scrolls = new Map<string, number>();

export const keptScroll = (key: string): number | undefined => scrolls.get(key);

export const keepScroll = (key: string, top: number): void => void scrolls.set(key, top);

export function useTapAgain(run: () => void): void {
  const { again } = usePlace();
  const seen = useRef(again);
  const top = useTop();
  useEffect(() => {
    if (seen.current === again) return;
    seen.current = again;
    if (top) run();
  }, [again]);
}

export function useKeptScroll(area: RefObject<HTMLElement | null>, key: string, ready: boolean): void {
  useLayoutEffect(() => {
    const element = area.current;
    const kept = scrolls.get(key) ?? 0;
    if (element !== null && ready && Math.abs(element.scrollTop - kept) > 1) element.scrollTop = kept;
  }, [area, key, ready]);
  const live = useRef(key);
  live.current = key;
  useEffect(() => {
    const element = area.current;
    if (element === null) return;
    const keep = (): void => {
      if (element.clientHeight > 0) scrolls.set(live.current, element.scrollTop);
    };
    element.addEventListener('scroll', keep, { passive: true });
    return () => element.removeEventListener('scroll', keep);
  }, [area]);
}
