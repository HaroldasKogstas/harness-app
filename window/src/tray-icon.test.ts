import { expect, test, vi } from 'vitest';
import { frameAt, frameCount, iconFrameMs } from '@harness/protocol/taskbar-icon';
import { bubblePixels, iconPixels, pulseTimer, trayIconPixels, whenChanged } from './tray-icon.ts';

const pixel = (pixels: Buffer, size: number, x: number, y: number): number[] => [...pixels.subarray((y * size + x) * 4, (y * size + x) * 4 + 4)];

const background = [0x15, 0x15, 0x15, 0xff];

const heat = (t: number): number[] => [0x3c + (0x3b - 0x3c) * t, 0x34 + (0x73 - 0x34) * t, 0xe3 + (0xf5 - 0xe3) * t].map(Math.round).concat(0xff);

test('the Harness icon is the I5 design at 32 px: a dark square, a 2 px border, and the H, in the gradient from top left to bottom right, in BGRA', () => {
  const icon = iconPixels(32);
  expect(icon).toHaveLength(32 * 32 * 4);
  expect(pixel(icon, 32, 0, 0)).toEqual(heat(1 / 64));
  expect(pixel(icon, 32, 31, 31)).toEqual(heat(63 / 64));
  expect(pixel(icon, 32, 1, 16)).toEqual(heat(18 / 64));
  expect(pixel(icon, 32, 2, 16)).toEqual(background);
  const row = (y: number): string => [...Array(32).keys()].map((x) => (pixel(icon, 32, x, y).join() === background.join() ? '.' : '#')).join('');
  expect(row(7)).toBe(`##${'.'.repeat(28)}##`);
  expect(row(8)).toBe('##.......####......####.......##');
  expect(row(14)).toBe('##.......##############.......##');
  expect(row(18)).toBe('##.......####......####.......##');
  expect(row(23)).toBe('##.......####......####.......##');
  expect(row(24)).toBe(`##${'.'.repeat(28)}##`);
});

test('at each size of Harness.ico, the border and the stems of the H snap to whole pixels, and the H stays centered', () => {
  for (const size of [16, 24, 32, 48, 64, 256]) {
    const icon = iconPixels(size);
    const mask = [...Array(size).keys()].map((y) => [...Array(size).keys()].map((x) => (pixel(icon, size, x, y).join() === background.join() ? '.' : '#')).join(''));
    for (const line of mask) expect(line).toBe([...line].reverse().join(''));
    expect(mask).toEqual([...mask].reverse());
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) expect(pixel(icon, size, x, y)[3]).toBe(0xff);
  }
  const small = iconPixels(16);
  const row = (y: number): string => [...Array(16).keys()].map((x) => (pixel(small, 16, x, y).join() === background.join() ? '.' : '#')).join('');
  expect([row(0), row(3), row(4), row(7), row(8), row(11), row(12), row(15)]).toEqual([
    '################',
    '#..............#',
    '#...##....##...#',
    '#...########...#',
    '#...########...#',
    '#...##....##...#',
    '#..............#',
    '################',
  ]);
});

const liveCore = [0x36, 0x5a, 0xff, 0xff];
const accent = [0x3b, 0x73, 0xf5, 0xff];

test('the tray icon is the Harness icon, with the live red-orange dot in a live halo while a Session runs, and a solid orange dot while one needs you', () => {
  const plain = trayIconPixels(32, null);
  expect(plain).toEqual(iconPixels(32));
  expect(pixel(trayIconPixels(32, 'running'), 32, 24, 24)).toEqual(liveCore);
  expect(pixel(trayIconPixels(32, 'needs'), 32, 24, 24)).toEqual(accent);
  const edge = (frame: number | null) => pixel(trayIconPixels(32, 'running', false, false, frame), 32, 24, 30);
  expect(pixel(trayIconPixels(32, 'needs'), 32, 24, 30)).toEqual(accent);
  expect(edge(null)).not.toEqual(accent);
  expect(edge(null)).not.toEqual(background);
});

test('each look runs at 10 frames per second with the period of its Running dot animation, and the breathing halo grows to the half period and shrinks back as a half sine, while the light core stays', () => {
  expect([frameCount('breath'), frameCount('ripple'), frameCount('morph'), frameCount('heartbeat')]).toEqual([16, 20, 26, 16]);
  expect(frameAt('breath', 1600)).toBe(0);
  expect(frameAt('ripple', 1010)).toBe(10);
  const halo = (frame: number) => pixel(trayIconPixels(32, 'running', false, false, frame), 32, 24, 30);
  expect(halo(8)[2]).toBeGreaterThan(halo(4)[2]!);
  expect(halo(4)[2]).toBeGreaterThan(halo(1)[2]!);
  expect(halo(4)).toEqual(halo(12));
  for (const frame of [0, 4, 8, 12]) expect(pixel(trayIconPixels(32, 'running', false, false, frame), 32, 24, 24)).toEqual(liveCore);
  expect(pixel(trayIconPixels(16, 'running', false, false, 8), 16, 12, 12)).toEqual(liveCore);
});

test('the heartbeat core beats larger at a tenth of its period than at rest', () => {
  const core = (frame: number): number => {
    const pixels = trayIconPixels(32, 'running', false, false, frame, 'heartbeat');
    return [...Array(32 * 32).keys()].filter((at) => pixel(pixels, 32, at % 32, Math.floor(at / 32)).join() === liveCore.join()).length;
  };
  expect(core(2)).toBeGreaterThan(core(10));
});

test('while sounds are muted, the tray icon has a mute mark in its top left corner', () => {
  expect(pixel(trayIconPixels(32, null), 32, 3, 3)).toEqual(background);
  expect(pixel(trayIconPixels(32, null, true), 32, 3, 3)).toEqual([0x4d, 0x48, 0xe5, 0xff]);
  expect(pixel(trayIconPixels(32, 'needs', true), 32, 24, 24)).toEqual([0x3b, 0x73, 0xf5, 0xff]);
});

test('when an update is ready, the tray icon has an update mark in its top right corner', () => {
  expect(pixel(trayIconPixels(32, null), 32, 28, 3)).toEqual(background);
  expect(pixel(trayIconPixels(32, null, false, true), 32, 28, 3)).toEqual([0x8a, 0xc3, 0x4c, 0xff]);
  expect(pixel(trayIconPixels(32, 'running', true, true), 32, 3, 3)).toEqual([0x4d, 0x48, 0xe5, 0xff]);
});

test('the count bubble is a small copy of the icon: a gradient ring in a dark outline, a dark fill, and gradient digits with a dark gap to the ring at each overlay size', () => {
  const rings: Record<number, number> = { 16: 6, 20: 7.25, 24: 9, 32: 12 };
  for (const size of [16, 20, 24, 32]) {
    for (const label of ['1', '3', '8', '9+']) {
      const bubble = bubblePixels(size, label);
      expect(pixel(bubble, size, 0, 0)).toEqual([0, 0, 0, 0]);
      const half = size / 2;
      expect(pixel(bubble, size, half, 0)).toEqual(background);
      expect(pixel(bubble, size, Math.round(size / 16), half)[2]).toBeGreaterThan(0xc0);
      const lit = [...Array(size).keys()].filter((x) => pixel(bubble, size, x, half - 1)[2]! > 0xc0 && Math.abs(x + 0.5 - half) < rings[size]! - 1);
      expect(lit.length).toBeGreaterThan(0);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const away = Math.hypot(x + 0.5 - half, y + 0.5 - half);
          if (away > rings[size]! - 1.5 && away < rings[size]! - 0.75) expect(pixel(bubble, size, x, y), `${size} px "${label}" at ${x},${y}`).toEqual(background);
        }
      }
    }
  }
});

test('the needs badge is a red disc in a dark outline with a white "!" inside the disc at each overlay size', () => {
  for (const size of [16, 20, 24, 32]) {
    const bubble = bubblePixels(size, '!', 'needs');
    const half = size / 2;
    expect(pixel(bubble, size, 0, 0)).toEqual([0, 0, 0, 0]);
    expect(pixel(bubble, size, half, 0)).toEqual(background);
    expect(pixel(bubble, size, Math.ceil(size / 8), half)).toEqual([0x4f, 0x55, 0xe6, 0xff]);
    const inked = [...Array(size * size).keys()].filter((at) => pixel(bubble, size, at % size, Math.floor(at / size)).join() === [0xff, 0xff, 0xff, 0xff].join() && Math.hypot((at % size) + 0.5 - half, Math.floor(at / size) + 0.5 - half) < half - 2);
    expect(inked.length, `${size} px`).toBeGreaterThan(size / 2);
  }
});

test('the dot and the mute mark have a 1 px dark ring, so they stand apart from the orange border', () => {
  for (const dot of ['needs', 'running'] as const) {
    expect(pixel(trayIconPixels(32, dot, true), 32, 15, 23)).toEqual(background);
    expect(pixel(trayIconPixels(16, dot, true), 16, 7, 11)).toEqual(background);
  }
  expect(pixel(trayIconPixels(32, null, true), 32, 9, 4)).toEqual(background);
  expect(pixel(trayIconPixels(16, null, true), 16, 4, 2)).toEqual(background);
});

test('the tray renders again only when its facts change', () => {
  const render = vi.fn();
  const update = whenChanged(render);
  update({ state: { running: 1, needs: 0, needing: [] }, update: false });
  update({ state: { running: 1, needs: 0, needing: [] }, update: false });
  expect(render).toHaveBeenCalledTimes(1);
  update({ state: { running: 2, needs: 0, needing: [] }, update: false });
  expect(render).toHaveBeenCalledTimes(2);
});

test('the pulse timer gives the frame of the time since its start at 10 frames per second, at most as fast as the taskbar of Windows 11 shows, only while it is on, and it stops when it is off', () => {
  vi.useFakeTimers();
  try {
    const shown: number[] = [];
    const pulse = pulseTimer((tick) => shown.push(tick));
    vi.advanceTimersByTime(1000);
    expect(shown).toEqual([]);
    pulse(true);
    pulse(true);
    vi.advanceTimersByTime(1000);
    expect(shown).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(iconFrameMs).toBe(100);
    pulse(false);
    vi.advanceTimersByTime(2000);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test('the pulse timer also stops when a frame turns it off, as a frame does when the animations of Windows go off', () => {
  vi.useFakeTimers();
  try {
    const shown: number[] = [];
    const pulse = pulseTimer((tick) => {
      shown.push(tick);
      if (tick === 3) pulse(false);
    });
    pulse(true);
    vi.advanceTimersByTime(2000);
    expect(shown).toEqual([1, 2, 3]);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
