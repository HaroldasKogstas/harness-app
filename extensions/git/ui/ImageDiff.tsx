import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { colorsVersion, onColors, type z } from '@harness/extension-api';
import type { BlobRef } from '../shared.ts';
import type { GitUi } from './Page.tsx';
import { zoomOf } from './place.ts';
import { useLength } from './Split.tsx';

type Blob = z.infer<typeof BlobRef>;

export type ImageMode = 'side' | 'swipe' | 'onion' | 'difference';

const modeNames: Record<ImageMode, string> = { side: 'Side by side', swipe: 'Swipe', onion: 'Onion skin', difference: 'Difference' };

type Loaded = { canvas: HTMLCanvasElement; width: number; height: number };

const checker = 'bg-[conic-gradient(var(--raised)_25%,var(--well)_0_50%,var(--raised)_0_75%,var(--well)_0)] bg-[length:16px_16px]';

function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

export function decodeTga(bytes: Uint8Array): ImageData | null {
  if (bytes.length < 18) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const [idLength, mapType, type] = [bytes[0] as number, bytes[1] as number, bytes[2] as number];
  const mapLength = view.getUint16(5, true);
  const mapBits = bytes[7] as number;
  const width = view.getUint16(12, true);
  const height = view.getUint16(14, true);
  const bits = bytes[16] as number;
  const topDown = ((bytes[17] as number) & 0x20) !== 0;
  const gray = type === 3 || type === 11;
  if (![2, 3, 10, 11].includes(type) || width === 0 || height === 0 || ![8, 16, 24, 32].includes(bits) || (gray && bits !== 8) || (!gray && bits === 8)) return null;
  let at = 18 + idLength + (mapType === 1 ? mapLength * Math.ceil(mapBits / 8) : 0);
  const step = bits / 8;
  const out = new Uint8ClampedArray(width * height * 4);
  const pixel = (index: number, from: number): void => {
    const row = Math.floor(index / width);
    const target = ((topDown ? row : height - 1 - row) * width + (index % width)) * 4;
    if (gray) {
      const value = bytes[from] ?? 0;
      out.set([value, value, value, 255], target);
    } else if (bits === 16) {
      const value = (bytes[from] ?? 0) | ((bytes[from + 1] ?? 0) << 8);
      out.set([((value >> 10) & 31) * 8.226, ((value >> 5) & 31) * 8.226, (value & 31) * 8.226, 255], target);
    } else out.set([bytes[from + 2] ?? 0, bytes[from + 1] ?? 0, bytes[from] ?? 0, bits === 32 ? (bytes[from + 3] ?? 255) : 255], target);
  };
  const total = width * height;
  if (type === 2 || type === 3) {
    for (let index = 0; index < total; index++, at += step) pixel(index, at);
  } else {
    for (let index = 0; index < total && at < bytes.length; ) {
      const head = bytes[at++] as number;
      const count = (head & 0x7f) + 1;
      if ((head & 0x80) !== 0) {
        for (let repeat = 0; repeat < count && index < total; repeat++) pixel(index++, at);
        at += step;
      } else for (let repeat = 0; repeat < count && index < total; repeat++, at += step) pixel(index++, at);
    }
  }
  return new ImageData(out, width, height);
}

async function loadImage(url: string, tga: boolean): Promise<Loaded> {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('This window cannot draw images.');
  if (tga) {
    const reply = await fetch(url);
    if (!reply.ok) throw new Error(`The image could not be read (${reply.status}).`);
    const data = decodeTga(new Uint8Array(await reply.arrayBuffer()));
    if (data === null) throw new Error('This TGA format is not supported.');
    canvas.width = data.width;
    canvas.height = data.height;
    context.putImageData(data, 0, 0);
    return { canvas, width: data.width, height: data.height };
  }
  const image = new Image();
  image.src = url;
  await image.decode();
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  context.drawImage(image, 0, 0);
  return { canvas, width: image.naturalWidth, height: image.naturalHeight };
}

function useImage(blob: Blob | null, path: string): { image: Loaded | null; error: string | null } {
  const [state, setState] = useState<{ url: string | null; image: Loaded | null; error: string | null }>({ url: null, image: null, error: null });
  const url = blob === null || (blob.lfs !== null && !blob.lfs.here) ? null : blob.url;
  const colors = useSyncExternalStore(onColors, colorsVersion);
  useEffect(() => {
    if (url === null) return;
    let live = true;
    loadImage(url, /\.tga$/i.test(path)).then(
      (image) => live && setState({ url, image, error: null }),
      (error: unknown) => live && setState({ url, image: null, error: error instanceof Error && error.message !== '' ? error.message : 'The image could not be read.' }),
    );
    return () => {
      live = false;
    };
  }, [url, path, colors]);
  return state.url === url ? state : { image: null, error: null };
}

function Canvas({ image, className = '', style }: { image: Loaded; className?: string; style?: CSSProperties }) {
  const box = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const target = box.current;
    if (target === null) return;
    target.width = image.width;
    target.height = image.height;
    target.getContext('2d')?.drawImage(image.canvas, 0, 0);
  }, [image]);
  return <canvas ref={box} style={style} className={`absolute inset-0 block size-full object-contain ${className}`} />;
}

const stageHeight = 420;
const wheelNotch = 100;
const zoomSpeed = (): number => Number(getComputedStyle(document.documentElement).getPropertyValue('--picture-zoom-speed')) || 25;
const mostScale = 32;

type Zoom = { zoom: number; setZoom(zoom: number): void; stages: Set<HTMLElement> };

function useZoom(place: string): Zoom {
  const [state, setState] = useState({ place, zoom: 1 });
  const stages = useRef(new Set<HTMLElement>());
  return { zoom: state.place === place ? state.zoom : 1, setZoom: (zoom) => setState({ place, zoom }), stages: stages.current };
}

function Stage({ width, height, view, children, ...handlers }: { width: number; height: number; view: Zoom; children: ReactNode; className?: string; onPointerDown?: ((event: ReactPointerEvent<HTMLDivElement>) => void) | undefined; onPointerMove?: ((event: ReactPointerEvent<HTMLDivElement>) => void) | undefined }) {
  const room = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const space = useLength(room, true) ?? width;
  const fit = Math.min(1, space / width, stageHeight / height);
  const scale = Math.min(mostScale, fit * view.zoom);
  const live = useRef({ view, fit, scale });
  const point = useRef<{ x: number; y: number; scale: number } | null>(null);
  live.current = { view, fit, scale };
  useEffect(() => {
    const element = box.current;
    if (element === null) return;
    const zoomAt = (x: number, y: number, next: number): void => {
      const now = live.current;
      const rect = element.getBoundingClientRect();
      const zoom = zoomOf(element);
      point.current = { x: (x - rect.left) / zoom, y: (y - rect.top) / zoom, scale: now.scale };
      now.view.setZoom(Math.min(mostScale / now.fit, Math.max(1, next)));
    };
    const wheel = (event: WheelEvent): void => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      event.stopPropagation();
      zoomAt(event.clientX, event.clientY, live.current.view.zoom * (1 + zoomSpeed() / 100) ** (-event.deltaY / wheelNotch));
    };
    let start: { gap: number; zoom: number; x: number; y: number } | null = null;
    const pinch = (event: TouchEvent): void => {
      const [a, b] = [event.touches[0], event.touches[1]];
      if (a === undefined || b === undefined) {
        start = null;
        return;
      }
      if (event.cancelable) event.preventDefault();
      const [x, y, gap] = [(a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2, Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY))];
      if (start === null) start = { gap, zoom: live.current.view.zoom, x, y };
      const panel = zoomOf(element);
      element.scrollBy((start.x - x) / panel, (start.y - y) / panel);
      Object.assign(start, { x, y });
      zoomAt(x, y, (start.zoom * gap) / start.gap);
    };
    const touches = ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const;
    const { stages } = live.current.view;
    const scroll = (): void => {
      for (const other of stages) {
        if (other === element) continue;
        const [left, top] = [element.scrollLeft, element.scrollTop];
        if (Math.abs(other.scrollLeft - left) > 1) other.scrollLeft = left;
        if (Math.abs(other.scrollTop - top) > 1) other.scrollTop = top;
      }
    };
    stages.add(element);
    element.addEventListener('wheel', wheel, { passive: false });
    for (const name of touches) element.addEventListener(name, pinch, { passive: false });
    element.addEventListener('scroll', scroll, { passive: true });
    return () => {
      stages.delete(element);
      element.removeEventListener('wheel', wheel);
      for (const name of touches) element.removeEventListener(name, pinch);
      element.removeEventListener('scroll', scroll);
    };
  }, []);
  useLayoutEffect(() => {
    const element = box.current;
    const at = point.current;
    point.current = null;
    if (element === null || at === null) return;
    const ratio = scale / at.scale;
    element.scrollLeft = (element.scrollLeft + at.x) * ratio - at.x;
    element.scrollTop = (element.scrollTop + at.y) * ratio - at.y;
  }, [scale]);
  return (
    <div ref={room} className="flex w-full min-w-0 justify-center">
      <div ref={box} data-own-wheel="" className="max-w-full touch-pan-x touch-pan-y overflow-auto" style={{ maxHeight: stageHeight }}>
        <div {...handlers} style={{ width: width * scale, height: height * scale }} className={`relative overflow-hidden ${scale > 2 ? '[&_canvas]:[image-rendering:pixelated]' : ''} ${checker} ${handlers.className ?? ''}`}>
          {children}
        </div>
      </div>
    </div>
  );
}

function Caption({ label, image, blob }: { label: string; image: Loaded | null; blob: Blob | null }) {
  const size = blob === null ? '' : sizeText(blob.size);
  return <p className="mt-1 text-center font-mono text-xs text-faint">{[label, image === null ? null : `${image.width} × ${image.height} px`, size].filter((part) => part !== null && part !== '').join(' · ')}</p>;
}

function Side({ label, blob, state, view }: { label: string; blob: Blob | null; state: { image: Loaded | null; error: string | null }; view: Zoom }) {
  return (
    <figure className="flex min-w-0 flex-1 flex-col items-center">
      <div className="flex min-h-[80px] w-full items-center justify-center">
        {blob === null ? (
          <p className="px-3 py-6 text-sm text-faint">None</p>
        ) : blob.lfs !== null && !blob.lfs.here ? (
          <p className="px-3 py-6 text-sm text-faint">Git LFS · Not downloaded</p>
        ) : state.error !== null ? (
          <p role="alert" className="px-3 py-6 text-sm text-red">{state.error}</p>
        ) : state.image === null ? (
          <p className="px-3 py-6 text-sm text-faint">…</p>
        ) : (
          <Stage width={state.image.width} height={state.image.height} view={view}>
            <Canvas image={state.image} />
          </Stage>
        )}
      </div>
      <Caption label={label} image={state.image} blob={blob} />
    </figure>
  );
}

function differenceOf(old: Loaded, now: Loaded): Loaded {
  const width = Math.max(old.width, now.width);
  const height = Math.max(old.height, now.height);
  const read = (image: Loaded): Uint8ClampedArray => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d') as CanvasRenderingContext2D;
    context.drawImage(image.canvas, 0, 0);
    return context.getImageData(0, 0, width, height).data;
  };
  const [a, b] = [read(old), read(now)];
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--acc').trim().replace('#', '');
  const mark = [0, 2, 4].map((at) => Number.parseInt(accent.slice(at, at + 2), 16) || 0);
  const out = new Uint8ClampedArray(a.length);
  for (let at = 0; at < a.length; at += 4) {
    const changed = a[at] !== b[at] || a[at + 1] !== b[at + 1] || a[at + 2] !== b[at + 2] || a[at + 3] !== b[at + 3];
    if (changed) out.set([mark[0] as number, mark[1] as number, mark[2] as number, 255], at);
    else out.set([b[at] as number, b[at + 1] as number, b[at + 2] as number, Math.round((b[at + 3] as number) * 0.25)], at);
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  (canvas.getContext('2d') as CanvasRenderingContext2D).putImageData(new ImageData(out, width, height), 0, 0);
  return { canvas, width, height };
}

export function ImageDiff({ api, path, old, now, names }: { api: GitUi; path: string; old: Blob | null; now: Blob | null; names?: { old: string; now: string } }) {
  const [mode, setMode] = useState<ImageMode>(api.useSetting('imageDiffHighlightPixels') ? 'difference' : 'side');
  const [amount, setAmount] = useState(50);
  const before = useImage(old, path);
  const after = useImage(now, path);
  const both = before.image !== null && after.image !== null;
  const [difference, setDifference] = useState<Loaded | null>(null);
  const scheme = useSyncExternalStore(onColors, colorsVersion);
  useEffect(() => {
    setDifference(mode === 'difference' && before.image !== null && after.image !== null ? differenceOf(before.image, after.image) : null);
  }, [mode, before.image, after.image, scheme]);
  const swipe = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.buttons !== 1) return;
    const box = event.currentTarget.getBoundingClientRect();
    setAmount(Math.round(Math.min(100, Math.max(0, ((event.clientX - box.left) / box.width) * 100))));
  };
  const twoSides = old !== null && now !== null;
  const labels = names ?? (twoSides ? { old: 'Before', now: 'After' } : { old: 'Deleted', now: 'Added' });
  const view = useZoom(`${path}|${old?.url}|${now?.url}`);
  const zoomed = view.zoom > 1.001;
  return (
    <div data-testid="image-diff" className="flex min-w-0 flex-col gap-2 px-3 py-2">
      {(twoSides || zoomed) && (
        <div className="flex flex-wrap items-center gap-1">
          {twoSides && (Object.keys(modeNames) as ImageMode[]).map((item) => (
            <button key={item} type="button" aria-pressed={mode === item} onClick={() => setMode(item)} className={`h-6 rounded-[3px] border px-2 text-sm ${mode === item ? 'border-line2 bg-active text-text' : 'border-transparent text-muted hover:bg-hover hover:text-text'}`}>
              {modeNames[item]}
            </button>
          ))}
          {(mode === 'swipe' || mode === 'onion') && both && <api.Range label={mode === 'swipe' ? 'Swipe position' : 'Opacity of the new image'} value={amount} min={0} max={100} onChange={setAmount} className="ml-2 w-40" />}
          {zoomed && (
            <button type="button" title="Back to the whole picture" onClick={() => view.setZoom(1)} className="h-6 rounded-[3px] px-2 text-sm text-muted hover:bg-hover hover:text-text">
              Fit
            </button>
          )}
        </div>
      )}
      {!twoSides || mode === 'side' || !both ? (
        <div className="flex min-w-0 gap-3">
          {old !== null && <Side label={labels.old} blob={old} state={before} view={view} />}
          {now !== null && <Side label={labels.now} blob={now} state={after} view={view} />}
        </div>
      ) : mode === 'difference' ? (
        <figure className="flex flex-col items-center">
          {difference !== null && (
            <Stage width={difference.width} height={difference.height} view={view}>
              <Canvas image={difference} />
            </Stage>
          )}
          <Caption label="Changed pixels" image={difference} blob={null} />
        </figure>
      ) : (
        <figure className="flex flex-col items-center">
          <Stage width={(before.image as Loaded).width} height={(before.image as Loaded).height} view={view} onPointerDown={mode === 'swipe' ? swipe : undefined} onPointerMove={mode === 'swipe' ? swipe : undefined} className={`select-none ${mode === 'swipe' ? 'touch-none cursor-ew-resize' : ''}`}>
            <Canvas image={before.image as Loaded} />
            <Canvas
              image={after.image as Loaded}
              style={mode === 'swipe' ? { clipPath: `inset(0 0 0 ${amount}%)` } : { opacity: amount / 100 }}
            />
            {mode === 'swipe' && <span aria-hidden="true" style={{ left: `${amount}%` }} className="absolute inset-y-0 w-px bg-acc" />}
          </Stage>
          <div className="flex gap-6">
            <Caption label={labels.old} image={before.image} blob={old} />
            <Caption label={labels.now} image={after.image} blob={now} />
          </div>
        </figure>
      )}
    </div>
  );
}
