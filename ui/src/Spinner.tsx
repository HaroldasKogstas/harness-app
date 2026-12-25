import { createContext, useContext } from 'react';
import type { DotLook, LiveLook } from '@harness/protocol/settings';

export const LiveLooks = createContext<{ spinner: LiveLook; dot: DotLook }>({ spinner: 'breath', dot: 'breath' });

const parts: Partial<Record<LiveLook, number>> = { wave: 3, bars: 3 };

export function liveClass(look: LiveLook): string {
  return `live live-${look}`;
}

const view =
  typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((entries) => {
        for (const entry of entries) entry.target.toggleAttribute('data-still', !entry.isIntersecting);
      })
    : null;

export function stillOutOfView(element: HTMLElement | null): (() => void) | undefined {
  if (element === null || view === null) return undefined;
  view.observe(element);
  return () => view.unobserve(element);
}

export function LiveParts({ look }: { look: LiveLook }) {
  return Array.from({ length: parts[look] ?? 0 }, (_, index) => <i key={index} />);
}

export function Spinner({ className = 'size-3.5', look }: { className?: string; look?: LiveLook }) {
  const chosen = useContext(LiveLooks).spinner;
  const shown = look ?? chosen;
  return (
    <span ref={stillOutOfView} aria-hidden="true" data-testid="spinner" data-look={shown} className={`${liveClass(shown)} ${className}`}>
      <LiveParts look={shown} />
    </span>
  );
}
