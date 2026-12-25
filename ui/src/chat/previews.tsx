import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { Icon, type IconName } from '../icons.tsx';
import { useKeyPart } from '../keys.tsx';
import { usePopup } from '../popups.ts';
import { showsKind } from '../remote/access.ts';
import { Wait } from '../Wait.tsx';
import { notchesOf } from '../wheel.ts';
import { fitScale, keepInView, nextScale, panBy, swipeStep, wheelStep, zoomStep, zoomTo, type PictureView, type Point, type Size } from './pictureZoom.ts';
import { usePixelRatio } from './Thumb.tsx';

export type PreviewImage = { src: string; name: string; path?: string; open?: () => void; show?: () => void; menu?: (at: { x: number; y: number }) => void };

type Shown = { images: readonly PreviewImage[]; index: number } | null;

let shown: Shown = null;
const listeners = new Set<() => void>();
const set = (next: Shown): void => {
  shown = next;
  for (const listener of listeners) listener();
};
const close = (): void => set(null);

export function openImages(images: readonly PreviewImage[], index: number): void {
  if (images.length > 0) set({ images, index: Math.min(Math.max(index, 0), images.length - 1) });
}

const fitMargin = 16;
const dragFrom = 4;
const keyPan = 120;
const glideFrom = 50;
const pixelsFrom = 3;
const swipeFrom = 8;
const swipeMs = 200;
const ground = 16;

export function LargeViewHost({ zoomSpeed = 25 }: { zoomSpeed?: number }) {
  const current = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => shown,
  );
  useEffect(() => document.documentElement.style.setProperty('--picture-zoom-speed', String(zoomSpeed)), [zoomSpeed]);
  return current === null ? null : <LargeView images={current.images} index={current.index} zoomSpeed={zoomSpeed} />;
}

function useFocusInside(box: { readonly current: HTMLElement | null }): void {
  useLayoutEffect(() => {
    const before = document.activeElement;
    const selection = window.getSelection();
    const range = selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : null;
    box.current?.focus({ preventScroll: true });
    return () => {
      if (!(before instanceof HTMLElement) || !before.isConnected) return;
      before.focus({ preventScroll: true });
      if (range === null || !before.isContentEditable || !before.contains(range.startContainer)) return;
      selection?.removeAllRanges();
      selection?.addRange(range);
    };
  }, []);
}

function useSizeOf(element: { readonly current: HTMLElement | null }): Size {
  const [size, setSize] = useState<Size>({ width: window.innerWidth, height: window.innerHeight });
  useLayoutEffect(() => {
    const box = element.current;
    if (box === null || typeof ResizeObserver === 'undefined') return;
    const measure = (): void => setSize((was) => (was.width === box.clientWidth && was.height === box.clientHeight ? was : { width: box.clientWidth, height: box.clientHeight }));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  return size;
}

function LargeView({ images, index, zoomSpeed }: { images: readonly PreviewImage[]; index: number; zoomSpeed: number }) {
  const image = images[index] as PreviewImage;
  const many = images.length > 1;
  const box = useRef<HTMLDivElement>(null);
  const stageBox = useRef<HTMLDivElement>(null);
  const stage = useSizeOf(stageBox);
  const ratio = usePixelRatio();
  const [sizes, setSizes] = useState<ReadonlyMap<string, Size>>(new Map());
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  const [zoomed, setZoomed] = useState<{ src: string; view: PictureView | null; glide: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const latest = useRef(zoomed);
  const press = useRef({ count: 0, moved: false, onPicture: false, pinch: false });
  const points = useRef(new Map<number, Point>());
  const [swipe, setSwipe] = useState<{ x: number; y: number; side: -1 | 0 | 1; glide: boolean } | null>(null);
  const finger = useRef<{ from: Point; along: 'x' | 'y' | null; last: Point; at: number; speed: number } | null>(null);
  const swipeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(swipeTimer.current), []);
  useFocusInside(box);
  usePopup(close);

  const natural = sizes.get(image.src);
  const picture: Size = { width: (natural?.width ?? 1) / ratio, height: (natural?.height ?? 1) / ratio };
  const fit = fitScale(picture, stage, fitMargin);
  const viewOf = (held: typeof zoomed): PictureView => keepInView((held?.src === image.src ? held.view : null) ?? { scale: fit, x: 0, y: 0 }, picture, stage);
  const view = viewOf(zoomed);
  const wide = picture.width * view.scale > stage.width + 0.5 || picture.height * view.scale > stage.height + 0.5;
  const ready = natural !== undefined;

  const apply = (next: PictureView, glide: boolean): void => {
    latest.current = { src: image.src, view: next.scale === fit ? null : next, glide };
    setZoomed(latest.current);
  };
  const middle: Point = { x: stage.width / 2, y: stage.height / 2 };
  const zoomBy = (step: number, at: Point, glide: boolean): void => {
    if (!ready) return;
    const from = viewOf(latest.current);
    apply(zoomTo(from, nextScale(from.scale, step, fit), at, picture, stage), glide);
  };
  const showAt = (scale: number, at: Point): void => {
    if (ready) apply(zoomTo(viewOf(latest.current), scale, at, picture, stage), true);
  };
  const pan = (deltaX: number, deltaY: number, glide: boolean, shiftKey = false): void => {
    if (ready) apply(panBy(viewOf(latest.current), { deltaX, deltaY, shiftKey }, picture, stage), glide);
  };
  const move = (by: number): void => {
    if (!many) return;
    latest.current = null;
    setZoomed(null);
    set({ images, index: (index + by + images.length) % images.length });
  };
  const at = (event: { clientX: number; clientY: number }): Point => {
    const frame = stageBox.current?.getBoundingClientRect();
    return { x: event.clientX - (frame?.left ?? 0), y: event.clientY - (frame?.top ?? 0) };
  };

  const onWheel = useRef<(event: WheelEvent) => void>(() => {});
  onWheel.current = (event) => {
    event.preventDefault();
    if (event.ctrlKey) zoomBy(wheelStep(zoomSpeed, notchesOf(event)), at(event), Math.abs(event.deltaY) >= glideFrom);
    else pan(event.deltaX, event.deltaY, Math.abs(event.deltaX) + Math.abs(event.deltaY) >= glideFrom, event.shiftKey);
  };
  useEffect(() => {
    const element = box.current;
    if (element === null) return;
    const wheel = (event: WheelEvent): void => onWheel.current(event);
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, []);

  const keys = useKeyPart('Large view', {
    'picture.previous': () => move(-1),
    'picture.next': () => move(1),
    'picture.zoomIn': () => zoomBy(zoomStep(zoomSpeed), middle, true),
    'picture.zoomOut': () => zoomBy(1 / zoomStep(zoomSpeed), middle, true),
    'picture.fit': () => showAt(fit, middle),
    'picture.actual': () => showAt(1, middle),
    'picture.up': () => pan(0, -keyPan, true),
    'picture.down': () => pan(0, keyPan, true),
    'picture.left': () => pan(-keyPan, 0, true),
    'picture.right': () => pan(keyPan, 0, true),
  });
  const ref = useCallback(
    (element: HTMLDivElement | null) => {
      box.current = element;
      return keys(element);
    },
    [keys],
  );
  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'Tab') {
      const buttons = [...(box.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])];
      const next = buttons.at((buttons.indexOf(document.activeElement as HTMLElement) + (event.shiftKey ? -1 : 1)) % buttons.length);
      event.preventDefault();
      return next?.focus();
    }
    if (event.ctrlKey || event.altKey) return;
    if (event.key === '+') zoomBy(zoomStep(zoomSpeed), middle, true);
    else if (event.key === '-') zoomBy(1 / zoomStep(zoomSpeed), middle, true);
    else if (event.key === '0') showAt(fit, middle);
    else if (event.key === '1') showAt(1, middle);
  };

  const follow = (event: PointerEvent<HTMLDivElement>): void => {
    const held = finger.current;
    if (held === null) return;
    const [x, y] = [event.clientX - held.from.x, event.clientY - held.from.y];
    if (held.along === null) {
      if (Math.hypot(x, y) < swipeFrom) return;
      if (Math.abs(x) > Math.abs(y) ? !many : y < 0) return void (finger.current = null);
      held.along = Math.abs(x) > Math.abs(y) ? 'x' : 'y';
      press.current.moved = true;
    }
    const passed = event.timeStamp - held.at;
    const on = held.along === 'x' ? event.clientX - held.last.x : event.clientY - held.last.y;
    if (passed > 0) held.speed = on / passed;
    held.last = { x: event.clientX, y: event.clientY };
    held.at = event.timeStamp;
    setSwipe(held.along === 'x' ? { x, y: 0, side: x < 0 ? 1 : -1, glide: false } : { x: 0, y: Math.max(0, y), side: 0, glide: false });
  };
  const letGo = (event: PointerEvent<HTMLDivElement>): void => {
    const held = finger.current;
    finger.current = null;
    if (held === null || held.along === null) return;
    const speed = event.timeStamp - held.at > 80 ? 0 : held.speed;
    const [x, y] = [held.last.x - held.from.x, held.last.y - held.from.y];
    if (held.along === 'y' && (y > stage.height * 0.2 || (y > 24 && speed > 0.5)) && event.type !== 'pointercancel') return close();
    const by = held.along === 'x' && event.type !== 'pointercancel' ? swipeStep(x, stage.width, speed) : 0;
    setSwipe({ x: -by * stage.width, y: 0, side: held.along === 'y' ? 0 : x < 0 ? 1 : -1, glide: true });
    swipeTimer.current = setTimeout(() => {
      if (by !== 0) move(by);
      setSwipe(null);
    }, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : swipeMs);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    points.current.set(event.pointerId, at(event));
    if (swipe !== null && !swipe.glide) setSwipe(null);
    finger.current = event.pointerType === 'touch' && points.current.size === 1 && ready && swipe === null && viewOf(latest.current).scale === fit ? { from: { x: event.clientX, y: event.clientY }, along: null, last: { x: event.clientX, y: event.clientY }, at: event.timeStamp, speed: 0 } : null;
    press.current = { count: press.current.count + 1, moved: false, onPicture: event.target instanceof HTMLImageElement, pinch: points.current.size > 1 };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const before = points.current.get(event.pointerId);
    if (before === undefined) return;
    if (finger.current !== null) return follow(event);
    const now = at(event);
    const far = Math.hypot(now.x - before.x, now.y - before.y);
    if (!press.current.moved && far < dragFrom) return;
    if (!press.current.moved) {
      press.current.moved = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDragging(true);
    }
    const other = [...points.current].find(([id]) => id !== event.pointerId)?.[1];
    points.current.set(event.pointerId, now);
    if (other === undefined) return pan(before.x - now.x, before.y - now.y, false);
    const [old, wideNow] = [Math.hypot(before.x - other.x, before.y - other.y), Math.hypot(now.x - other.x, now.y - other.y)];
    if (old > 0) zoomBy(wideNow / old, { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 }, false);
  };
  const onPointerEnd = (event: PointerEvent<HTMLDivElement>): void => {
    points.current.delete(event.pointerId);
    letGo(event);
    if (points.current.size > 0) return;
    setDragging(false);
    if (press.current.pinch && viewOf(latest.current).scale < fit) showAt(fit, middle);
  };

  const opens = showsKind('path-action') && images.some((item) => item.open !== undefined);
  const shows = showsKind('path-action') && images.some((item) => item.show !== undefined);
  const button = (label: string, icon: IconName, run: (() => void) | undefined, look: { word?: string; turn?: boolean; title?: string } = {}): ReactNode => (
    <button type="button" aria-label={label} title={look.title ?? label} disabled={run === undefined} onClick={run}>
      <Icon name={icon} className={look.turn === true ? 'size-4 rotate-180' : 'size-4'} />
      {look.word !== undefined && <span className="picture-word">{look.word}</span>}
    </button>
  );
  const beside = (side: number): PreviewImage => images[(index + side + images.length) % images.length] as PreviewImage;
  const placeOf = (src: string): { picture: Size; view: PictureView; x: number } | null => {
    const size = sizes.get(src);
    if (size === undefined) return null;
    if (src === image.src) return { picture, view, x: swipe?.x ?? 0 };
    if (swipe === null || swipe.side === 0 || src !== beside(swipe.side).src) return null;
    const own = { width: size.width / ratio, height: size.height / ratio };
    return { picture: own, view: keepInView({ scale: fitScale(own, stage, fitMargin), x: 0, y: 0 }, own, stage), x: swipe.side * stage.width + swipe.x };
  };
  const near = many ? [...new Set([index, (index + 1) % images.length, (index + images.length - 1) % images.length].map((item) => (images[item] as PreviewImage).src))] : [image.src];

  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label="Large view"
      tabIndex={-1}
      data-own-wheel=""
      onKeyDown={onKeyDown}
      style={swipe === null || swipe.y === 0 ? undefined : ({ '--shade': 1 - Math.min(0.7, (swipe.y / stage.height) * 1.4) } as CSSProperties)}
      className="large-view no-drag @container fixed inset-0 z-50 flex flex-col overflow-hidden outline-none"
    >
      <div
        ref={stageBox}
        data-testid="picture-stage"
        data-loose={wide ? '' : undefined}
        data-dragging={dragging && wide ? '' : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClick={(event) => !press.current.moved && !(event.target instanceof HTMLImageElement) && event.detail < 2 && close()}
        onDoubleClick={(event) => {
          if (press.current.count < 2 || press.current.moved || !press.current.onPicture) return;
          const scale = viewOf(latest.current).scale;
          showAt(scale !== fit ? fit : fit === 1 ? 2 : 1, at(event));
        }}
        onContextMenu={(event) => {
          if (event.target instanceof HTMLImageElement && image.menu === undefined) return;
          event.preventDefault();
          if (event.target instanceof HTMLImageElement) image.menu?.({ x: event.clientX, y: event.clientY });
        }}
        className="picture-stage relative min-h-0 flex-1 overflow-hidden select-none"
      >
        {!ready && !broken.has(image.src) && <Wait text="Loading the image…" className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" />}
        {broken.has(image.src) && (
          <p role="alert" className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-red">
            The image did not load.
          </p>
        )}
        {near.map((src) => {
          const here = src === image.src;
          const place = placeOf(src);
          return (
            <img
              key={src}
              src={src}
              alt={here ? image.name : ''}
              aria-hidden={here ? undefined : true}
              decoding="sync"
              draggable={false}
              onLoad={(event) => {
                const { naturalWidth, naturalHeight } = event.currentTarget;
                setSizes((old) => new Map(old).set(src, { width: naturalWidth || 512, height: naturalHeight || 512 }));
              }}
              onError={() => setBroken((old) => new Set(old).add(src))}
              data-zoomed={here && view.scale !== fit ? '' : undefined}
              data-pixels={here && place !== null && view.scale >= pixelsFrom ? '' : undefined}
              data-glide={here && !dragging && zoomed?.src === src && zoomed.glide ? '' : undefined}
              data-swipe={place !== null && swipe?.glide === true ? '' : undefined}
              style={
                place === null
                  ? { visibility: 'hidden' }
                  : {
                      width: place.picture.width,
                      height: place.picture.height,
                      backgroundSize: `${ground / place.view.scale}px ${ground / place.view.scale}px`,
                      transform: `translate3d(${Math.round((place.view.x + place.x) * ratio) / ratio}px, ${Math.round((place.view.y + (swipe?.y ?? 0)) * ratio) / ratio}px, 0) scale(${place.view.scale})`,
                    }
              }
              className="large-view-image absolute top-0 left-0 max-w-none origin-top-left"
            />
          );
        })}
      </div>
      <div className="flex flex-none justify-center px-2 py-2">
        <div role="toolbar" aria-label="Picture" data-testid="picture-bar" className="picture-bar">
          {many && (
            <span className="picture-steps flex items-center">
              {button('Previous image', 'right', () => move(-1), { turn: true, title: 'Previous image (Left)' })}
              <span data-testid="picture-place" className="text-center whitespace-nowrap" style={{ minWidth: `${2 * String(images.length).length + 5}ch` }}>
                {`${index + 1} of ${images.length}`}
              </span>
              {button('Next image', 'right', () => move(1), { title: 'Next image (Right)' })}
            </span>
          )}
          <span data-testid="picture-name" title={image.name} className="w-60 max-w-[60cqw] truncate px-1.5 text-center leading-normal text-text">
            {image.name}
          </span>
          <span className="flex items-center">
            {button('Zoom out', 'minus', () => zoomBy(1 / zoomStep(zoomSpeed), middle, true), { title: 'Zoom out (-)' })}
            <span data-testid="picture-zoom" className="w-[6ch] text-center text-text">
              {ready ? `${Math.round(view.scale * 100)}%` : '–'}
            </span>
            {button('Zoom in', 'plus', () => zoomBy(zoomStep(zoomSpeed), middle, true), { title: 'Zoom in (+)' })}
            <button type="button" aria-pressed={view.scale === fit} title="Fit the picture to the window (0)" onClick={() => showAt(fit, middle)}>
              Fit
            </button>
            <button type="button" aria-pressed={ready && view.scale === 1} title="One picture pixel on one screen pixel (1)" onClick={() => showAt(1, middle)}>
              100%
            </button>
          </span>
          <span className="flex items-center">
            {opens && button('Open', 'external', image.open, { word: 'Open', title: 'Open in the default app' })}
            {shows && button('Show in Explorer', 'folder', image.show, { word: 'Show in Explorer' })}
            {button('Close', 'x', close, { word: 'Close', title: 'Close (Esc)' })}
          </span>
        </div>
      </div>
    </div>
  );
}
