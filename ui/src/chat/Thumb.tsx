import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { colorsVersion, onColors } from '@harness/protocol/color-scheme';
import { usePanelFactor } from '../zoom.tsx';
import type { Size } from './pictureZoom.ts';
import { boxFor } from './shrink.ts';
import { isFresh, keptThumb, loadThumb, naturalSize, watchSizes, type Thumbnail } from './thumbs.ts';

const nearBy = '600px';
const resizeMs = 150;
const border = 2;
const widest = 16 / 9;

function watchRatio(listener: () => void): () => void {
  window.addEventListener('resize', listener);
  return () => window.removeEventListener('resize', listener);
}

export const usePixelRatio = (): number => useSyncExternalStore(watchRatio, () => window.devicePixelRatio || 1);

function useDeviceSize(canvas: { readonly current: HTMLCanvasElement | null }, off: boolean): Size | null {
  const [size, setSize] = useState<Size | null>(null);
  useLayoutEffect(() => {
    const element = canvas.current;
    if (off || element === null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const box = entries.at(-1)?.devicePixelContentBoxSize[0];
      if (box !== undefined && box.inlineSize > 0 && box.blockSize > 0) flushSync(() => setSize((was) => (was?.width === box.inlineSize && was.height === box.blockSize ? was : { width: box.inlineSize, height: box.blockSize })));
    });
    observer.observe(element, { box: 'device-pixel-content-box' });
    return () => observer.disconnect();
  }, [off]);
  return size;
}

function useNear(canvas: { readonly current: HTMLCanvasElement | null }, eager: boolean): boolean {
  const [near, setNear] = useState(eager || typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const element = canvas.current;
    if (near || element === null) return;
    const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && setNear(true), { rootMargin: nearBy, scrollMargin: nearBy });
    observer.observe(element);
    return () => observer.disconnect();
  }, [near]);
  return near;
}

export function Thumb({
  src,
  alt,
  height,
  style,
  className = '',
  eager = false,
  onShown,
  onFail,
}: {
  src: string;
  alt: string;
  height?: number;
  style?: CSSProperties;
  className?: string;
  eager?: boolean;
  onShown?(): void;
  onFail?(why: 'gone' | 'broken'): void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawn = useRef<{ thumb: Thumbnail; src: string; colors: number } | null>(null);
  const colors = useSyncExternalStore(onColors, colorsVersion);
  const ratio = usePixelRatio() * usePanelFactor();
  const natural = useSyncExternalStore(watchSizes, () => naturalSize(src));
  const lastNatural = useRef(natural);
  lastNatural.current = natural ?? lastNatural.current;
  const measured = useDeviceSize(canvas, height !== undefined);
  const near = useNear(canvas, eager);
  const high = height === undefined ? null : Math.round((height - border) * ratio);
  const chip = high === null ? null : lastNatural.current === undefined ? { width: high, height: high } : boxFor(lastNatural.current, high, 1, widest);
  const size = chip ?? measured;
  const unknown = high !== null && natural === undefined;

  const draw = (thumb: Thumbnail): void => {
    const element = canvas.current;
    if (element === null || (drawn.current?.thumb === thumb && drawn.current.colors === colors)) return;
    element.width = thumb.bitmap.width;
    element.height = thumb.bitmap.height;
    element.getContext('2d')?.drawImage(thumb.bitmap, 0, 0);
    element.dataset.drawn = '';
    const first = drawn.current?.src !== src;
    drawn.current = { thumb, src, colors };
    if (first) onShown?.();
  };

  useLayoutEffect(() => {
    const have = size === null || unknown ? undefined : keptThumb(src, size);
    if (have !== undefined) draw(have);
  }, [src, size?.width, size?.height, unknown, colors]);

  useEffect(() => {
    if (size === null || !near) return;
    const have = unknown ? undefined : keptThumb(src, size);
    if (have !== undefined && isFresh(have)) return;
    let current = true;
    const ask = (): void =>
      void loadThumb(src, unknown ? { height: size.height, least: 1, most: widest } : size).then((made) => {
        if (!current) return;
        if (typeof made !== 'string') draw(made);
        else onFail?.(made);
      });
    const timer = setTimeout(ask, have === undefined && drawn.current?.src === src ? resizeMs : 0);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [src, size?.width, size?.height, unknown, near]);

  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label={alt}
      data-src={src}
      className={`${height === undefined ? '' : 'box-content'} ${className}`}
      style={chip === null ? style : { width: chip.width / ratio, height: chip.height / ratio }}
    />
  );
}
