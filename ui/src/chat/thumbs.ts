import type { Size } from './pictureZoom.ts';
import { boxFor, cropFor } from './shrink.ts';
import type { ShrinkAnswer, ShrinkAsk, ThumbBox } from './shrink-worker.ts';

export type Thumbnail = { bitmap: ImageBitmap; natural: Size; tag: string | null; at: number };
export type ThumbResult = Thumbnail | 'gone' | 'broken';

const mostBytes = 96 * 1024 * 1024;
const mostSizes = 2000;
const freshMs = 5000;

const kept = new Map<string, Thumbnail>();
const sizes = new Map<string, Size>();
const loads = new Map<string, Promise<ThumbResult>>();
const listeners = new Set<() => void>();
const waiting = new Map<number, (answer: ShrinkAnswer) => void>();
let bytes = 0;
let asks = 0;
let worker: Worker | null | undefined;

const bytesOf = (thumb: Thumbnail): number => thumb.bitmap.width * thumb.bitmap.height * 4;
export const pictureOf = (src: string): string => (src.startsWith('/attachment?') ? (decodeURIComponent(src).split(/[\\/]/).at(-1) ?? src) : src);
const keyOf = (src: string, size: Size): string => `${size.width}x${size.height} ${pictureOf(src)}`;

export const isFresh = (thumb: Thumbnail): boolean => thumb.tag === null || performance.now() - thumb.at < freshMs;

export const naturalSize = (src: string): Size | undefined => sizes.get(pictureOf(src));

export function watchSizes(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function keptThumb(src: string, size: Size): Thumbnail | undefined {
  const key = keyOf(src, size);
  const thumb = kept.get(key);
  if (thumb === undefined) return undefined;
  kept.delete(key);
  kept.set(key, thumb);
  return thumb;
}

function keep(src: string, thumb: Thumbnail): void {
  const key = keyOf(src, thumb.bitmap);
  const old = kept.get(key);
  if (old !== undefined) bytes -= bytesOf(old);
  kept.delete(key);
  kept.set(key, thumb);
  bytes += bytesOf(thumb);
  for (const [first, item] of kept) {
    if (bytes <= mostBytes || first === key) break;
    kept.delete(first);
    bytes -= bytesOf(item);
  }
  const before = sizes.get(pictureOf(src));
  if (before?.width === thumb.natural.width && before.height === thumb.natural.height) return;
  sizes.set(pictureOf(src), thumb.natural);
  const oldest = sizes.keys().next().value;
  if (sizes.size > mostSizes && oldest !== undefined) sizes.delete(oldest);
  listeners.forEach((listener) => listener());
}

function workerNow(): Worker | null {
  if (worker !== undefined) return worker;
  if (typeof Worker === 'undefined') return (worker = null);
  const made = new Worker(new URL('./shrink-worker.ts', import.meta.url), { type: 'module' });
  made.onmessage = (event: MessageEvent<ShrinkAnswer>) => {
    waiting.get(event.data.id)?.(event.data);
    waiting.delete(event.data.id);
  };
  made.onerror = () => {
    worker = null;
    for (const [id, done] of waiting) done({ id, kind: 'broken' });
    waiting.clear();
  };
  return (worker = made);
}

function ask(message: Omit<ShrinkAsk, 'id'>): Promise<ShrinkAnswer> {
  const id = ++asks;
  const to = workerNow();
  if (to === null) return Promise.resolve({ id, kind: 'broken' });
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    to.postMessage({ id, ...message } satisfies ShrinkAsk);
  });
}

async function fromElement(src: string, box: ThumbBox): Promise<ThumbResult> {
  const picture = new Image();
  picture.src = src;
  try {
    await picture.decode();
    const natural = { width: picture.naturalWidth || 512, height: picture.naturalHeight || 512 };
    const size = 'least' in box ? boxFor(natural, box.height, box.least, box.most) : box;
    const canvas = new OffscreenCanvas(size.width, size.height);
    const pen = canvas.getContext('2d');
    if (pen === null) return 'broken';
    const crop = cropFor(natural, size);
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(picture, crop.x, crop.y, crop.width, crop.height, 0, 0, size.width, size.height);
    return { bitmap: canvas.transferToImageBitmap(), natural, tag: null, at: performance.now() };
  } catch {
    return 'broken';
  }
}

async function load(src: string, box: ThumbBox, tag: string | null): Promise<ThumbResult> {
  const answer = await ask({ src: new URL(src, window.location.href).href, box, tag });
  const old = 'least' in box ? undefined : kept.get(keyOf(src, box));
  if (answer.kind === 'gone') return 'gone';
  if (answer.kind === 'same' && old !== undefined) {
    old.at = performance.now();
    return old;
  }
  const made = answer.kind === 'made' ? { bitmap: answer.bitmap, natural: answer.natural, tag: answer.tag, at: performance.now() } : await fromElement(src, box);
  if (typeof made !== 'string') keep(src, made);
  return made;
}

export function loadThumb(src: string, box: ThumbBox): Promise<ThumbResult> {
  const key = `${JSON.stringify(box)} ${src}`;
  const running = loads.get(key);
  if (running !== undefined) return running;
  const started = load(src, box, 'least' in box ? null : (kept.get(keyOf(src, box))?.tag ?? null)).finally(() => loads.delete(key));
  loads.set(key, started);
  return started;
}

export async function copyPicture(src: string): Promise<boolean> {
  try {
    const png = async (): Promise<Blob> => {
      const url = await pngOf(src);
      if (url === null) throw new Error('No picture');
      return new Blob([Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (char) => char.charCodeAt(0))], { type: 'image/png' });
    };
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png() })]);
    return true;
  } catch {
    return false;
  }
}

export function saveFile(src: string, path: string): void {
  const link = document.createElement('a');
  link.href = `${src}&save`;
  link.download = path.split(/[\\/]/).at(-1) ?? 'file';
  link.click();
}

export async function pngOf(src: string): Promise<string | null> {
  const picture = new Image();
  picture.src = src;
  try {
    await picture.decode();
    const canvas = document.createElement('canvas');
    canvas.width = picture.naturalWidth;
    canvas.height = picture.naturalHeight;
    canvas.getContext('2d')?.drawImage(picture, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}
