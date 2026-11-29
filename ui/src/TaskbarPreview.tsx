import { useEffect, useRef } from 'react';
import type { TaskbarLook } from '@harness/protocol/settings';
import { frameCount, iconFrameMs, taskbarIconPixels, type IconLook } from '@harness/protocol/taskbar-icon';

const made = new Map<string, ImageData>();

function frameImage(size: number, look: IconLook, frame: number | null): ImageData {
  const key = `${size} ${look} ${frame}`;
  const known = made.get(key);
  if (known !== undefined) return known;
  const pixels = taskbarIconPixels(size, frame, look);
  const rgba = new Uint8ClampedArray(pixels.length);
  for (let at = 0; at < pixels.length; at += 4) {
    const alpha = pixels[at + 3]!;
    const scale = alpha === 0 ? 0 : 0xff / alpha;
    rgba[at] = pixels[at + 2]! * scale;
    rgba[at + 1] = pixels[at + 1]! * scale;
    rgba[at + 2] = pixels[at]! * scale;
    rgba[at + 3] = alpha;
  }
  const image = new ImageData(rgba, size, size);
  made.set(key, image);
  return image;
}

export function TaskbarPreview({ look }: { look: TaskbarLook }) {
  const small = useRef<HTMLCanvasElement>(null);
  const large = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvases = [small.current, large.current].filter((canvas) => canvas !== null);
    if (small.current === null || typeof IntersectionObserver === 'undefined') return;
    const size = Math.round(24 * devicePixelRatio);
    canvases.forEach((canvas, index) => {
      canvas.width = size;
      canvas.height = size;
      canvas.style.width = `${(size * (index + 1)) / devicePixelRatio}px`;
      canvas.style.height = canvas.style.width;
    });
    const animated = look === 'none' ? null : look;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const draw = (frame: number | null): void => {
      const image = frameImage(size, animated ?? 'breath', frame);
      for (const canvas of canvases) canvas.getContext('2d')?.putImageData(image, 0, 0);
    };
    let timer = 0;
    let visible = false;
    let shown = -1;
    const update = (): void => {
      clearInterval(timer);
      timer = 0;
      if (animated === null || reduce.matches) return draw(null);
      if (shown === -1) draw((shown = 0));
      if (!visible) return;
      const start = performance.now() - shown * iconFrameMs;
      timer = window.setInterval(() => {
        const frame = Math.round((performance.now() - start) / iconFrameMs) % frameCount(animated);
        if (frame !== shown) draw((shown = frame));
      }, iconFrameMs);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting === true;
      update();
    });
    observer.observe(small.current);
    reduce.addEventListener('change', update);
    update();
    return () => {
      clearInterval(timer);
      observer.disconnect();
      reduce.removeEventListener('change', update);
    };
  }, [look]);
  return (
    <span className="flex items-center gap-3" data-testid="taskbar-preview" data-look={look}>
      <canvas ref={small} aria-hidden="true" title="Taskbar size" />
      <canvas ref={large} aria-hidden="true" title="Two times the taskbar size" className="[image-rendering:pixelated]" />
    </span>
  );
}
