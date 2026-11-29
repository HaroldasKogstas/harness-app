import { useEffect, useState, useSyncExternalStore } from 'react';
import { Icon } from '../icons.tsx';
import { usePopup } from '../popups.ts';
import { Wait } from '../Wait.tsx';

export type PreviewImage = { src: string; name: string; open?: () => void; show?: () => void; menu?: (at: { x: number; y: number }) => void };

type Shown = { images: readonly PreviewImage[]; index: number } | null;

let shown: Shown = null;
const listeners = new Set<() => void>();
const set = (next: Shown): void => {
  shown = next;
  for (const listener of listeners) listener();
};

export function openImages(images: readonly PreviewImage[], index: number): void {
  if (images.length > 0) set({ images, index: Math.min(Math.max(index, 0), images.length - 1) });
}

export function LargeViewHost() {
  const current = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => shown,
  );
  const move = (by: number): void => {
    if (current !== null) set({ ...current, index: (current.index + by + current.images.length) % current.images.length });
  };
  useEffect(() => {
    if (current === null) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') set(null);
      else if (event.key === 'ArrowLeft') move(-1);
      else if (event.key === 'ArrowRight') move(1);
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });
  const [done, setDone] = useState<string | null>(null);
  const [broken, setBroken] = useState<string | null>(null);
  usePopup(current === null ? null : () => set(null));
  if (current === null) return null;
  const image = current.images[current.index];
  const loading = image !== undefined && done !== image.src;
  const many = current.images.length > 1;
  const arrow = (by: number, label: string, icon: 'right') => (
    <button type="button" aria-label={label} onClick={() => move(by)} className={`flex size-9 items-center justify-center rounded-[3px] border border-line2 bg-raised text-muted hover:text-text ${by < 0 ? 'rotate-180' : ''}`}>
      <Icon name={icon} className="size-4" />
    </button>
  );
  return (
    <div role="dialog" aria-label="Large view" data-backdrop="" className="large-view no-drag fixed inset-0 z-50 flex flex-col bg-well px-6 pb-6" onClick={(event) => event.target instanceof HTMLElement && event.target.dataset.backdrop !== undefined && event.detail < 2 && set(null)}>
      <div data-backdrop="" className="flex min-h-0 flex-1 items-center justify-center gap-3">
        {many && arrow(-1, 'Previous image', 'right')}
        <figure className="relative flex max-h-full min-w-0 flex-col items-center gap-2">
          {loading && <Wait text="Loading the image…" className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" />}
          {image !== undefined && broken === image.src && (
            <p role="alert" className="text-red">
              The image did not load.
            </p>
          )}
          <img
            src={image?.src}
            alt={image?.name}
            onLoad={() => setDone(image?.src ?? null)}
            onError={() => {
              setDone(image?.src ?? null);
              setBroken(image?.src ?? null);
            }}
            onContextMenu={(event) => {
              if (image?.menu === undefined) return;
              event.preventDefault();
              image.menu({ x: event.clientX, y: event.clientY });
            }}
            className="large-view-image max-w-full object-contain"
          />
          <figcaption className="flex items-center gap-3 font-mono text-[11.5px] text-muted">
            {many ? `${image?.name} · ${current.index + 1} of ${current.images.length}` : image?.name}
            <button type="button" title="Close the image view (Esc)" onClick={() => set(null)} className="btn btn-secondary gap-1.5">
              <Icon name="x" className="size-3.5" />
              Close
            </button>
            {image?.open !== undefined && (
              <button type="button" onClick={image.open} className="btn btn-secondary">
                Open
              </button>
            )}
            {image?.show !== undefined && (
              <button type="button" onClick={image.show} className="btn btn-secondary">
                Show in Explorer
              </button>
            )}
          </figcaption>
        </figure>
        {many && arrow(1, 'Next image', 'right')}
      </div>
    </div>
  );
}
