import type { AppIcon } from '@harness/protocol/app-icons';
import type { TaskbarBadge } from '@harness/protocol/tray';
import { heat, iconBackground as background, iconFrameMs, iconPixels as paintIcon, trayIconPixels as paintTray, type Color, type Dot, type IconLook } from '@harness/protocol/taskbar-icon';

export type { Dot, IconLook };

type BadgeKind = NonNullable<TaskbarBadge>['kind'];

const toBuffer = (pixels: Uint8Array): Buffer => Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength);

export const iconPixels = (size: number, icon: AppIcon = 'harness'): Buffer => toBuffer(paintIcon(size, icon));

export const trayIconPixels = (...args: Parameters<typeof paintTray>): Buffer => toBuffer(paintTray(...args));

export const taskbarIconPixels = (size: number, frame: number | null = null, look: IconLook = 'breath', icon: AppIcon = 'harness'): Buffer => trayIconPixels(size, 'running', false, false, frame, look, icon);

function icoBitmap(size: number, pixels: Buffer): Buffer {
  const row = size * 4;
  const mask = Math.ceil(size / 32) * 4 * size;
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(row * size + mask, 20);
  const flipped = Buffer.alloc(row * size);
  for (let y = 0; y < size; y++) pixels.copy(flipped, (size - 1 - y) * row, y * row, (y + 1) * row);
  return Buffer.concat([header, flipped, Buffer.alloc(mask)]);
}

export function icoFile(pixels: (size: number) => Buffer, sizes: readonly number[] = [16, 20, 24, 32, 48]): Buffer {
  const images = sizes.map((size) => icoBitmap(size, pixels(size)));
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach((image, index) => {
    const at = 6 + 16 * index;
    const size = (sizes[index] ?? 0) % 256;
    head.writeUInt8(size, at);
    head.writeUInt8(size, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(image.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += image.length;
  });
  return Buffer.concat([head, ...images]);
}

const smallGlyphs: Record<string, string[]> = {
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '001', '001', '001'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
  '+': ['000', '010', '111', '010', '000'],
  '!': ['1', '1', '1', '0', '1'],
};

const tallGlyphs: Record<string, string[]> = {
  '0': ['0110', '1001', '1001', '1001', '1001', '1001', '0110'],
  '1': ['0010', '0110', '0010', '0010', '0010', '0010', '0111'],
  '2': ['0110', '1001', '0001', '0010', '0100', '1000', '1111'],
  '3': ['1110', '0001', '0001', '0110', '0001', '0001', '1110'],
  '4': ['1001', '1001', '1001', '1111', '0001', '0001', '0001'],
  '5': ['1111', '1000', '1000', '1110', '0001', '0001', '1110'],
  '6': ['0110', '1000', '1000', '1110', '1001', '1001', '0110'],
  '7': ['1111', '0001', '0001', '0010', '0010', '0100', '0100'],
  '8': ['0110', '1001', '1001', '0110', '1001', '1001', '0110'],
  '9': ['0110', '1001', '1001', '0111', '0001', '0001', '0110'],
  '+': ['000', '000', '010', '111', '010', '000', '000'],
  '!': ['11', '11', '11', '11', '00', '11', '11'],
};

const boldGlyphs: Record<string, string[]> = {
  '0': ['011110', '110011', '110011', '110011', '110011', '110011', '110011', '011110'],
  '1': ['001100', '011100', '001100', '001100', '001100', '001100', '001100', '011110'],
  '2': ['011110', '110011', '000011', '000110', '001100', '011000', '110000', '111111'],
  '3': ['011110', '110011', '000011', '001110', '000011', '000011', '110011', '011110'],
  '4': ['110011', '110011', '110011', '111111', '000011', '000011', '000011', '000011'],
  '5': ['111111', '110000', '110000', '111110', '000011', '000011', '110011', '011110'],
  '6': ['011110', '110000', '110000', '111110', '110011', '110011', '110011', '011110'],
  '7': ['111111', '000011', '000011', '000110', '001100', '001100', '001100', '001100'],
  '8': ['011110', '110011', '110011', '011110', '110011', '110011', '110011', '011110'],
  '9': ['011110', '110011', '110011', '110011', '011111', '000011', '000011', '011110'],
  '+': ['000000', '001100', '001100', '111111', '111111', '001100', '001100', '000000'],
  '!': ['11', '11', '11', '11', '11', '00', '11', '11'],
};

const thickGlyphs: Record<string, string[]> = {
  '0': ['01110', '11011', '11011', '11011', '11011', '11011', '01110'],
  '1': ['0110', '1110', '0110', '0110', '0110', '0110', '1111'],
  '2': ['01110', '11011', '00011', '00110', '01100', '11000', '11111'],
  '3': ['11110', '00011', '00011', '01110', '00011', '00011', '11110'],
  '4': ['11011', '11011', '11011', '11111', '00011', '00011', '00011'],
  '5': ['11111', '11000', '11110', '00011', '00011', '11011', '01110'],
  '6': ['01110', '11000', '11000', '11110', '11011', '11011', '01110'],
  '7': ['11111', '00011', '00011', '00110', '01100', '01100', '01100'],
  '8': ['01110', '11011', '11011', '01110', '11011', '11011', '01110'],
  '9': ['01110', '11011', '11011', '01111', '00011', '00011', '01110'],
  '+': ['000', '000', '010', '111', '010', '000', '000'],
  '!': ['11', '11', '11', '11', '00', '11', '11'],
};

const boldTallGlyphs: Record<string, string[]> = Object.fromEntries(
  Object.entries(boldGlyphs).map(([char, rows]) => [char, [...rows.slice(0, 3), rows[2]!, ...rows.slice(3, 6), rows[5]!, ...rows.slice(6)]]),
);

type BubbleLook = { outline: number; ring: number; glyphs: Record<string, string[]>; scale: number; pairGlyphs?: Record<string, string[]> };

const bubbleLooks: Record<number, BubbleLook> = {
  16: { outline: 1, ring: 1, glyphs: thickGlyphs, scale: 1, pairGlyphs: tallGlyphs },
  20: { outline: 1, ring: 1.75, glyphs: boldGlyphs, scale: 1, pairGlyphs: thickGlyphs },
  24: { outline: 1, ring: 2, glyphs: boldTallGlyphs, scale: 1 },
  32: { outline: 1.5, ring: 2.5, glyphs: thickGlyphs, scale: 2 },
};

const lookOf = (size: number): BubbleLook => bubbleLooks[size] ?? { outline: size / 16, ring: size / 12, glyphs: size < 28 ? tallGlyphs : smallGlyphs, scale: size < 28 ? 1 : Math.floor(size / 16) };

const subsamples = 4;

function smoothCanvas(size: number, paint: (x: number, y: number) => Color | null): Buffer {
  const pixels = Buffer.alloc(size * size * 4);
  const count = subsamples * subsamples;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sum = [0, 0, 0, 0];
      for (let sy = 0; sy < subsamples; sy++) {
        for (let sx = 0; sx < subsamples; sx++) {
          const color = paint(x + (sx + 0.5) / subsamples, y + (sy + 0.5) / subsamples);
          if (color === null) continue;
          sum[0]! += color[0];
          sum[1]! += color[1];
          sum[2]! += color[2];
          sum[3]! += 1;
        }
      }
      const at = (y * size + x) * 4;
      pixels[at] = Math.round(sum[2]! / count);
      pixels[at + 1] = Math.round(sum[1]! / count);
      pixels[at + 2] = Math.round(sum[0]! / count);
      pixels[at + 3] = Math.round((sum[3]! / count) * 0xff);
    }
  }
  return pixels;
}

const needsColors: { fill: Color; ink: Color } = { fill: [0xe6, 0x55, 0x4f], ink: [0xff, 0xff, 0xff] };

export function bubblePixels(size: number, label: string, kind: BadgeKind = 'count'): Buffer {
  const look = lookOf(size);
  const glyphs = label.length > 1 ? (look.pairGlyphs ?? look.glyphs) : look.glyphs;
  const height = glyphs['0']!.length;
  const rows = [...Array(height).keys()].map((row) => [...label].map((char) => glyphs[char]?.[row] ?? '').join('0'));
  const width = rows[0]?.length ?? 0;
  const radius = size / 2;
  const center = size / 2;
  const fill = radius - look.outline - (kind === 'count' ? look.ring : 0);
  const reach = (left: number, top: number): number =>
    Math.max(
      ...rows.flatMap((line, row) =>
        [...line].flatMap((bit, column) => {
          if (bit !== '1') return [];
          const dx = Math.max(Math.abs(left + column * look.scale - center), Math.abs(left + (column + 1) * look.scale - center));
          const dy = Math.max(Math.abs(top + row * look.scale - center), Math.abs(top + (row + 1) * look.scale - center));
          return [Math.hypot(dx, dy)];
        }),
      ),
    );
  const lefts = [Math.floor(center - (width * look.scale) / 2), Math.ceil(center - (width * look.scale) / 2)];
  const tops = [Math.floor(center - (height * look.scale) / 2), Math.ceil(center - (height * look.scale) / 2)];
  const [left, top] = lefts.flatMap((left) => tops.map((top) => [left, top] as const)).reduce((best, next) => (reach(...next) < reach(...best) - 1e-9 ? next : best));
  return smoothCanvas(size, (x, y) => {
    const away = Math.hypot(x - center, y - center);
    if (away > radius) return null;
    if (away > radius - look.outline) return background;
    if (away > fill) return heat(x, y, size);
    const column = Math.floor((x - left) / look.scale);
    const row = Math.floor((y - top) / look.scale);
    if (kind === 'needs') return rows[row]?.[column] === '1' ? needsColors.ink : needsColors.fill;
    return rows[row]?.[column] === '1' ? heat(x, y, size) : background;
  });
}

export function pulseTimer(show: (tick: number) => void): (on: boolean) => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let start = 0;
  const next = (tick: number): void => {
    const mine = setTimeout(
      () => {
        const now = Math.max(tick, Math.floor((performance.now() - start) / iconFrameMs));
        show(now);
        if (timer === mine) next(now + 1);
      },
      Math.max(0, start + tick * iconFrameMs - performance.now()),
    );
    timer = mine;
  };
  return (on) => {
    if (!on) {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      return;
    }
    if (timer !== null) return;
    start = performance.now();
    next(1);
  };
}

export function whenChanged<T>(apply: (value: T) => void): (value: T) => void {
  let last: string | null = null;
  return (value) => {
    const key = JSON.stringify(value);
    if (key === last) return;
    last = key;
    apply(value);
  };
}
