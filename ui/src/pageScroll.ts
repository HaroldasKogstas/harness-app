import { useLayoutEffect, type RefObject } from 'react';

type Spot = { path: string; top: number; left: number };

const waitMs = 3000;
const saveMs = 250;
const placesKept = 60;
const storeKey = 'page-scroll';

const hands = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

function stored(): Map<string, readonly Spot[]> {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(storeKey) ?? '[]');
    return new Map(Array.isArray(rows) ? (rows as Array<[string, Spot[]]>) : []);
  } catch {
    return new Map();
  }
}

const places = stored();

function keep(place: string, spots: readonly Spot[]): void {
  const all = stored();
  for (const map of [places, all]) {
    map.delete(place);
    if (spots.length > 0) map.set(place, spots);
  }
  try {
    localStorage.setItem(storeKey, JSON.stringify([...all].slice(-placesKept)));
  } catch {
    return;
  }
}

export const pageAgain = 'page-again';

export function pageToTop(): void {
  const page = document.querySelector('[data-group-focus="true"] [data-testid="page"]') ?? document.querySelector('[data-testid="page"]');
  const moved = [...(page?.querySelectorAll('*') ?? [])].filter((element) => element.scrollTop > 0);
  const area = (element: Element): number => element.clientWidth * element.clientHeight;
  moved.sort((one, two) => area(two) - area(one))[0]?.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  page?.dispatchEvent(new Event(pageAgain));
}

export const forgetPageScroll = (place: string): void => keep(place, []);

function pathOf(root: Element, element: Element): string {
  const path: number[] = [];
  for (let node = element; node !== root && node.parentElement !== null; node = node.parentElement) path.unshift([...node.parentElement.children].indexOf(node));
  return path.join('/');
}

const elementAt = (root: Element, path: string): Element | undefined => (path === '' ? root : path.split('/').reduce<Element | undefined>((element, index) => element?.children[Number(index)], root));

export function usePageScroll(root: RefObject<HTMLElement | null>, place: string | undefined): void {
  useLayoutEffect(() => {
    const page = root.current;
    if (page === null || place === undefined) return;
    const seen = new Map<Element, Spot>();
    const see = (element: Element, path = pathOf(page, element)): void => void seen.set(element, { path, top: element.scrollTop, left: element.scrollLeft });
    let wanted = places.get(place) ?? [];
    const watch = new MutationObserver(() => restore());
    const stop = (): void => {
      watch.disconnect();
      window.clearTimeout(timer);
      for (const hand of hands) page.removeEventListener(hand, touched, true);
    };
    const giveUp = (): void => {
      wanted = [];
      stop();
    };
    const touched = (event: Event): void => void ((event instanceof KeyboardEvent && (event.ctrlKey || event.altKey || event.metaKey || ['Control', 'Alt', 'Meta', 'Shift'].includes(event.key))) || giveUp());
    const timer = window.setTimeout(giveUp, waitMs);
    const restore = (): void => {
      wanted = wanted.filter((spot) => {
        const element = elementAt(page, spot.path);
        if (element === undefined) return true;
        if (element.scrollTop > (seen.get(element)?.top ?? 0) + 1) return false;
        element.scrollTop = spot.top;
        element.scrollLeft = spot.left;
        see(element, spot.path);
        return Math.abs(element.scrollTop - spot.top) > 1 || Math.abs(element.scrollLeft - spot.left) > 1;
      });
      if (wanted.length === 0) stop();
    };
    const save = (): void => keep(place, [...[...seen.values()].filter((spot) => (spot.top > 0 || spot.left > 0) && !wanted.some((item) => item.path === spot.path)), ...wanted]);
    let saving = 0;
    const scrolled = (event: Event): void => {
      if (!(event.target instanceof Element)) return;
      see(event.target);
      window.clearTimeout(saving);
      saving = window.setTimeout(save, saveMs);
    };
    page.addEventListener('scroll', scrolled, true);
    for (const hand of hands) page.addEventListener(hand, touched, true);
    watch.observe(page, { childList: true, subtree: true });
    restore();
    return () => {
      stop();
      page.removeEventListener('scroll', scrolled, true);
      window.clearTimeout(saving);
      save();
    };
  }, [root, place]);
}
