import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Icon } from '../icons.tsx';
import { useKeyPart } from '../keys.tsx';
import { usePopup } from '../popups.ts';
import { showsKind } from '../remote/access.ts';
import { Wait } from '../Wait.tsx';
import { fitView, isFit, zoomAt, type PictureView } from './pictureZoom.ts';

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
  const [zoomed, setZoomed] = useState<{ src: string; view: PictureView } | null>(null);
  const [drag, setDrag] = useState<{ pointer: number; x: number; y: number } | null>(null);
  const picture = useRef<HTMLImageElement>(null);
  const image = current?.images[current.index];
  const view = zoomed !== null && zoomed.src === image?.src ? zoomed.view : fitView;
  const zoom = (way: 1 | -1, event: Event): void => {
    const element = picture.current;
    if (image === undefined || element === null || !(event instanceof WheelEvent)) return;
    const frame = element.offsetParent?.getBoundingClientRect() ?? { left: 0, top: 0 };
    setZoomed({ src: image.src, view: zoomAt(view, way, { x: event.clientX - frame.left - element.offsetLeft, y: event.clientY - frame.top - element.offsetTop }) });
  };
  const keys = useKeyPart('Large view', { 'picture.zoomIn': (event) => zoom(1, event), 'picture.zoomOut': (event) => zoom(-1, event) });
  usePopup(current === null ? null : () => set(null));
  if (current === null) return null;
  const loading = image !== undefined && done !== image.src;
  const many = current.images.length > 1;
  const arrow = (by: number, label: string, icon: 'right') => (
    <button type="button" aria-label={label} onClick={() => move(by)} className={`relative z-10 flex size-9 items-center justify-center rounded-[3px] border border-line2 bg-raised text-muted hover:text-text ${by < 0 ? 'rotate-180' : ''}`}>
      <Icon name={icon} className="size-4" />
    </button>
  );
  return (
    <div ref={keys} role="dialog" aria-label="Large view" data-backdrop="" className="large-view no-drag fixed inset-0 z-50 flex flex-col overflow-hidden bg-well px-6 pb-6" onClick={(event) => event.target instanceof HTMLElement && event.target.dataset.backdrop !== undefined && event.detail < 2 && set(null)}>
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
            ref={picture}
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
            draggable={false}
            onDoubleClick={() => setZoomed(null)}
            onPointerDown={(event) => {
              if (event.button !== 0 || isFit(view)) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              setDrag({ pointer: event.pointerId, x: event.clientX, y: event.clientY });
            }}
            onPointerMove={(event) => {
              if (drag === null || drag.pointer !== event.pointerId || image === undefined) return;
              setDrag({ ...drag, x: event.clientX, y: event.clientY });
              setZoomed({ src: image.src, view: { ...view, x: view.x + event.clientX - drag.x, y: view.y + event.clientY - drag.y } });
            }}
            onPointerUp={() => setDrag(null)}
            onPointerCancel={() => setDrag(null)}
            data-zoomed={isFit(view) ? undefined : ''}
            data-dragging={drag === null ? undefined : ''}
            style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
            className="large-view-image max-w-full origin-top-left object-contain"
          />
          <figcaption className="relative z-10 flex items-center gap-3 rounded-[3px] bg-well px-2 py-1 font-mono text-[11.5px] text-muted">
            {many ? `${image?.name} · ${current.index + 1} of ${current.images.length}` : image?.name}
            {!isFit(view) && (
              <span data-testid="picture-zoom" className="chip text-text">
                {Math.round(view.scale * 100)}%
              </span>
            )}
            <button type="button" title="Close the image view (Esc)" onClick={() => set(null)} className="btn btn-secondary gap-1.5">
              <Icon name="x" className="size-3.5" />
              Close
            </button>
            {image?.open !== undefined && showsKind('path-action') && (
              <button type="button" onClick={image.open} className="btn btn-secondary">
                Open
              </button>
            )}
            {image?.show !== undefined && showsKind('path-action') && (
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
