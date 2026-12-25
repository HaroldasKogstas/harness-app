import { popupCount } from '../popups.ts';

const mainScript = /<script[^>]*type="module"[^>]*src="([^"]+)"/;

export function scriptOf(page: string): string | null {
  return mainScript.exec(page)?.[1] ?? null;
}

export async function hasNewPage(): Promise<boolean> {
  try {
    const response = await fetch(`${location.pathname}${location.search}`, { cache: 'no-store' });
    const next = response.ok ? scriptOf(await response.text()) : null;
    return next !== null && document.querySelector(`script[src="${CSS.escape(next)}"]`) === null;
  } catch {
    return false;
  }
}

const quietMs = 3_000;

const lookMs = 500;

const longestMs = 600_000;

export const frameInput = 'harness-frame-input';

export const frameHeld = 'harness-frame-held';

export const inputKinds = ['keydown', 'pointerdown', 'pointermove', 'wheel', frameInput] as const;

const touches = [...inputKinds, frameHeld] as const;

export const loadHeld = (): boolean => popupCount() > 0 || document.querySelector('[data-holds-load]') !== null || document.documentElement.hasAttribute('data-keyboard') || document.getSelection()?.isCollapsed === false;

let waits = false;

export function loadWhenQuiet(busy: () => boolean, load: () => void): void {
  if (waits) return;
  waits = true;
  const began = Date.now();
  let touched = began;
  const touch = (): void => void (touched = Date.now());
  const seen = (): void => (document.visibilityState === 'hidden' ? look() : touch());
  for (const kind of touches) window.addEventListener(kind, touch, { capture: true, passive: true });
  document.addEventListener('visibilitychange', seen);
  const timer = setInterval(() => look(), lookMs);
  function look(): void {
    const now = Date.now();
    if (loadHeld()) touch();
    const quiet = document.visibilityState === 'hidden' || now - touched >= quietMs;
    if (now - began < longestMs && (busy() || !quiet)) return;
    clearInterval(timer);
    for (const kind of touches) window.removeEventListener(kind, touch, { capture: true });
    document.removeEventListener('visibilitychange', seen);
    waits = false;
    load();
  }
}
