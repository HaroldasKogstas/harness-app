import { gitLogoAt, type AppIcon } from './app-icons.ts';
import type { TaskbarLook } from './settings.ts';

export type Dot = 'running' | 'needs' | null;

export type Color = readonly [number, number, number];

type Rgba = readonly [number, number, number, number];

export type IconLook = Exclude<TaskbarLook, 'none'>;

export const iconBackground: Color = [0x15, 0x15, 0x15];
const heatFrom: Color = [0xe3, 0x34, 0x3c];
const heatTo: Color = [0xf5, 0x73, 0x3b];
const accent: Color = [0xf5, 0x73, 0x3b];
const liveCore: Color = [0xff, 0x5a, 0x36];
const liveHalo: Color = [0xf2, 0x39, 0x2b];
const muteMark: Color = [0xe5, 0x48, 0x4d];
const updateMark: Color = [0x4c, 0xc3, 0x8a];

export const iconFps = 10;

export const iconFrameMs = 1000 / iconFps;

export const lookPeriods: Record<IconLook, number> = { breath: 1600, ripple: 2000, morph: 2600, heartbeat: 1600 };

export const frameCount = (look: IconLook): number => Math.round(lookPeriods[look] / iconFrameMs);

export const frameAt = (look: IconLook, ms: number): number => Math.round(ms / iconFrameMs) % frameCount(look);

type Ease = (t: number) => number;

export function cubicBezier(x1: number, y1: number, x2: number, y2: number): Ease {
  const at = (a: number, b: number, u: number): number => 3 * a * u * (1 - u) ** 2 + 3 * b * u * u * (1 - u) + u ** 3;
  return (t) => {
    let low = 0;
    let high = 1;
    for (let step = 0; step < 32; step++) {
      const middle = (low + high) / 2;
      if (at(x1, x2, middle) < t) low = middle;
      else high = middle;
    }
    return at(y1, y2, (low + high) / 2);
  };
}

const easeInOut = cubicBezier(0.42, 0, 0.58, 1);
const easeOut = cubicBezier(0, 0, 0.58, 1);
const sineOut = cubicBezier(0.61, 1, 0.88, 1);
const sineIn = cubicBezier(0.12, 0, 0.39, 0);
const rippleEase = cubicBezier(0.2, 0.6, 0.35, 1);

type Stop = readonly [at: number, value: number, ease?: Ease];

export function keyframes(stops: readonly Stop[], ease: Ease, t: number): number {
  const next = stops.findIndex(([at]) => at > t);
  if (next <= 0) return stops.at(-1)![1];
  const [from, value, own] = stops[next - 1]!;
  const [to, target] = stops[next]!;
  return value + (target - value) * (own ?? ease)((t - from) / (to - from));
}

export const heat = (x: number, y: number, size: number): Color => {
  const t = (x + y) / (2 * size);
  const channel = (index: 0 | 1 | 2): number => Math.round(heatFrom[index] + (heatTo[index] - heatFrom[index]) * t);
  return [channel(0), channel(1), channel(2)];
};

const mix = (from: Color, to: Color, part: number): Color => {
  const channel = (index: 0 | 1 | 2): number => Math.round(from[index] + (to[index] - from[index]) * part);
  return [channel(0), channel(1), channel(2)];
};

const subsamples = 4;

function canvas(size: number, paint: (x: number, y: number) => Color | Rgba | null, smooth: (x: number, y: number) => boolean = () => false): Uint8Array {
  const pixels = new Uint8Array(size * size * 4);
  const samples = (x: number, y: number): Array<readonly [number, number]> =>
    smooth(x + 0.5, y + 0.5) ? [...Array(subsamples * subsamples).keys()].map((at) => [x + ((at % subsamples) + 0.5) / subsamples, y + (Math.floor(at / subsamples) + 0.5) / subsamples] as const) : [[x + 0.5, y + 0.5]];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sum = [0, 0, 0, 0];
      const points = samples(x, y);
      for (const [px, py] of points) {
        const color = paint(px, py);
        if (color === null) continue;
        const alpha = color.length === 4 ? color[3] / 0xff : 1;
        sum[0]! += color[2] * alpha;
        sum[1]! += color[1] * alpha;
        sum[2]! += color[0] * alpha;
        sum[3]! += alpha;
      }
      const at = (y * size + x) * 4;
      for (let channel = 0; channel < 3; channel++) pixels[at + channel] = Math.round(sum[channel]! / points.length);
      pixels[at + 3] = Math.round((sum[3]! / points.length) * 0xff);
    }
  }
  return pixels;
}

type Layer = { color: Color; alpha: number; hits(dx: number, dy: number): boolean };

const disk = (radius: number, color: Color, alpha = 1): Layer => ({ color, alpha, hits: (dx, dy) => Math.hypot(dx, dy) <= radius });

const ring = (outer: number, width: number, color: Color, alpha: number): Layer => ({ color, alpha, hits: (dx, dy) => Math.hypot(dx, dy) <= outer && Math.hypot(dx, dy) > outer - width });

function roundedSquare(half: number, turn: number, corner: number): (dx: number, dy: number) => boolean {
  const cos = Math.cos((turn * Math.PI) / 180);
  const sin = Math.sin((turn * Math.PI) / 180);
  return (dx, dy) => {
    const qx = Math.abs(dx * cos + dy * sin) - (half - corner);
    const qy = Math.abs(dy * cos - dx * sin) - (half - corner);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) <= corner;
  };
}

const square = (half: number, turn: number, color: Color, alpha: number): Layer => ({ color, alpha, hits: roundedSquare(half, turn, half * 0.28) });

const strong = (opacity: number): number => 1 - (1 - opacity) ** 2;

function liveLayers(core: number, edge: number, phase: number | null, look: IconLook): Layer[] {
  const scaled = (scale: number): number => edge * (0.62 + ((scale - 0.45) * 0.38) / 0.55);
  if (phase === null) return [disk(core + (edge - core) * 0.7, liveHalo, 0.55), disk(core, liveCore)];
  if (look === 'ripple') {
    const grown = rippleEase(phase);
    return [ring(scaled(0.45 + 0.55 * grown), Math.max(1, edge * 0.3), liveHalo, strong(0.9 * (1 - grown))), disk(core, liveCore)];
  }
  if (look === 'morph') {
    const shift = (square: number, dot: number): Stop[] => [[0, square], [0.4, square], [0.55, dot], [0.85, dot], [1, square]];
    const at = (stops: Stop[]): number => keyframes(stops, easeInOut, phase);
    return [square(scaled(at(shift(0.42, 0.34))), at([[0, 0], [0.4, 90], [1, 90]]), liveCore, at(shift(1, 0))), disk(scaled(at(shift(0.32, 0.46))), liveCore, at(shift(0, 1)))];
  }
  if (look === 'heartbeat') {
    const beat = keyframes([[0, 0.45], [0.1, 0.58], [0.2, 0.46], [0.28, 0.54], [0.4, 0.45], [1, 0.45]], easeInOut, phase);
    const haloStops = (start: number, peak: number, end: number): Stop[] => [[0, start], [0.12, peak], [0.6, end], [1, end]];
    return [disk(scaled(keyframes(haloStops(0.5, 0.72, 1), easeOut, phase)), liveHalo, strong(keyframes(haloStops(0, 0.35, 0), easeOut, phase))), disk(scaled(beat), liveCore)];
  }
  const breath = (from: number, to: number): number => keyframes([[0, from, sineOut], [0.5, to, sineIn], [1, from]], easeInOut, phase);
  return [disk(scaled(breath(0.49, 1)), liveHalo, strong(breath(0.12, 0.4))), disk(core, liveCore)];
}

function livePaint(core: number, edge: number, phase: number | null, look: IconLook): (dx: number, dy: number) => Color | null {
  const layers = liveLayers(core, edge, phase, look).filter((layer) => layer.alpha > 0);
  return (dx, dy) => layers.reduce<Color | null>((under, layer) => (layer.hits(dx, dy) ? mix(under ?? iconBackground, layer.color, layer.alpha) : under), null);
}

function snap(exact: number, total: number): number {
  const near = Math.max(1, Math.round(exact));
  if ((total - near) % 2 === 0) return near;
  return Math.abs(near - 1 - exact) < Math.abs(near + 1 - exact) && near > 1 ? near - 1 : near + 1;
}

type Mark = { hits(x: number, y: number): boolean; smooth: boolean };

function hMark(size: number): Mark {
  const unit = size / 32;
  const stem = Math.max(1, Math.round(4 * unit));
  const width = snap(14 * unit, size);
  const height = snap(16 * unit, size);
  const bar = snap(4 * unit, height);
  const left = (size - width) / 2;
  const top = (size - height) / 2;
  const barTop = top + (height - bar) / 2;
  return {
    smooth: false,
    hits: (x, y) => x > left && x < left + width && y > top && y < top + height && (x < left + stem || x > left + width - stem || (y > barTop && y < barTop + bar)),
  };
}

function segmentDistance(x: number, y: number, from: readonly [number, number], to: readonly [number, number]): number {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const t = Math.max(0, Math.min(1, ((x - from[0]) * dx + (y - from[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - from[0] - t * dx, y - from[1] - t * dy);
}

function gitMark(size: number): Mark {
  const exact = gitLogoAt(size, 0.78);
  const line = Math.max(1, Math.round(exact.line));
  const radius = (line + 2 * Math.max(1, Math.round((2 * exact.dot - line) / 2))) / 2;
  const grid = (value: number): number => (line % 2 === 1 ? Math.floor(value) + 0.5 : Math.round(value));
  const a = [grid(exact.a[0]), grid(exact.a[1])] as const;
  const b = [a[0], grid(exact.b[1])] as const;
  const reach = Math.round(exact.c[0] - exact.a[0]);
  const c = [a[0] + reach, a[1] + reach] as const;
  const start = [a[0] - size, a[1] - size] as const;
  const diamond = roundedSquare(exact.half / Math.SQRT2, 45, exact.corner);
  const branch = (x: number, y: number): boolean =>
    [a, b, c].some(([cx, cy]) => Math.hypot(x - cx, y - cy) <= radius) || (Math.abs(x - a[0]) <= line / 2 && y >= a[1] && y <= b[1]) || segmentDistance(x, y, start, c) <= line / 2;
  return { smooth: true, hits: (x, y) => diamond(x - exact.center, y - exact.center) && !branch(x, y) };
}

const marks: Record<AppIcon, (size: number) => Mark> = { harness: hMark, git: gitMark };

function iconPaint(size: number, icon: AppIcon): { paint(x: number, y: number): Color; smooth(x: number, y: number): boolean } {
  const border = Math.max(1, Math.round((2 * size) / 32));
  const mark = marks[icon](size);
  const inside = (x: number, y: number): boolean => x >= border && y >= border && x <= size - border && y <= size - border;
  return {
    paint: (x, y) => (!inside(x, y) || mark.hits(x, y) ? heat(x, y, size) : iconBackground),
    smooth: (x, y) => mark.smooth && inside(x, y),
  };
}

export function iconPixels(size: number, icon: AppIcon = 'harness'): Uint8Array {
  const { paint, smooth } = iconPaint(size, icon);
  return canvas(size, paint, smooth);
}

export function trayIconPixels(size: number, dot: Dot, muted = false, update = false, frame: number | null = null, look: IconLook = 'breath', mark: AppIcon = 'harness'): Uint8Array {
  const { paint: icon, smooth: iconSmooth } = iconPaint(size, mark);
  const radius = size * 0.24;
  const center = size - radius - 0.5;
  const live = livePaint(radius * 0.62, radius, frame === null ? null : (frame % frameCount(look)) / frameCount(look), look);
  return canvas(
    size,
    (x, y) => {
      if (muted) {
        const corner = Math.hypot(x - size * 0.14, y - size * 0.14);
        if (corner <= size * 0.14) return muteMark;
        if (corner <= size * 0.14 + 1) return iconBackground;
      }
      if (update) {
        const corner = Math.hypot(x - size * 0.86, y - size * 0.14);
        if (corner <= size * 0.14) return updateMark;
        if (corner <= size * 0.14 + size / 16) return null;
      }
      if (dot !== null) {
        const away = Math.hypot(x - center, y - center);
        if (dot === 'needs' && away <= radius) return accent;
        const paint = dot === 'running' ? live(x - center, y - center) : null;
        if (paint !== null) return paint;
        if (away <= radius + 1) return iconBackground;
      }
      return icon(x, y);
    },
    (x, y) => (dot === 'running' && Math.hypot(x - center, y - center) <= radius + 2) || iconSmooth(x, y),
  );
}

export const taskbarIconPixels = (size: number, frame: number | null = null, look: IconLook = 'breath', icon: AppIcon = 'harness'): Uint8Array => trayIconPixels(size, 'running', false, false, frame, look, icon);
