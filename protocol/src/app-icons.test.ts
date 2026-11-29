import { expect, test } from 'vitest';
import { appIcons, icoSizes, windowIcon } from './app-icons.ts';
import { iconBackground, iconPixels } from './taskbar-icon.ts';

const dark = [iconBackground[2], iconBackground[1], iconBackground[0], 0xff].join();

const maskOf = (pixels: Uint8Array, size: number): string[] =>
  [...Array(size).keys()].map((y) => [...Array(size).keys()].map((x) => (pixels.subarray((y * size + x) * 4, (y * size + x) * 4 + 4).join() === dark ? '.' : '#')).join(''));

test('each icon of the set is the same tile: the border of the Harness icon, and a mark that keeps a dark gap to the border and stays centered', () => {
  for (const size of icoSizes) {
    const border = Math.max(1, Math.round((2 * size) / 32));
    const harness = iconPixels(size);
    for (const icon of appIcons) {
      const pixels = iconPixels(size, icon);
      const mask = maskOf(pixels, size);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const at = (y * size + x) * 4;
          const edge = x < border || y < border || x >= size - border || y >= size - border;
          if (edge) expect(pixels.subarray(at, at + 4), `${icon} ${size} border at ${x},${y}`).toEqual(harness.subarray(at, at + 4));
          const near = x <= border || y <= border || x >= size - border - 1 || y >= size - border - 1;
          if (near && !edge) expect(mask[y]![x], `${icon} ${size} gap at ${x},${y}`).toBe('.');
          expect(pixels[at + 3]).toBe(0xff);
        }
      }
      const inner = mask.slice(border, size - border).map((row) => row.slice(border, size - border));
      const rows = inner.flatMap((row, y) => (row.includes('#') ? [y] : []));
      const columns = [...Array(size - 2 * border).keys()].filter((x) => inner.some((row) => row[x] === '#'));
      expect(rows.length, `${icon} ${size} has a mark`).toBeGreaterThan(0);
      expect(Math.abs(rows[0]! + rows.at(-1)! - (inner.length - 1)), `${icon} ${size} centered from top to bottom`).toBeLessThanOrEqual(1);
      expect(Math.abs(columns[0]! + columns.at(-1)! - (inner.length - 1)), `${icon} ${size} centered from left to right`).toBeLessThanOrEqual(1);
    }
  }
});

test('the Git icon is the diamond of the Git logo, with its branch in the dark of the tile', () => {
  for (const size of icoSizes) {
    const mask = maskOf(iconPixels(size, 'git'), size);
    expect(mask[size / 2]![Math.round(size * 0.3)], `${size} diamond`).toBe('#');
    expect(mask[Math.round(size * 0.6)]![size / 2], `${size} trunk`).toBe('.');
  }
});

test('a window shows the icon of the page in its focused Tab, else the icon of its preset, else the Harness icon', () => {
  expect(windowIcon('git', 'harness')).toBe('git');
  expect(windowIcon(undefined, 'git')).toBe('git');
  expect(windowIcon(null, null)).toBe('harness');
  expect(windowIcon(undefined, undefined)).toBe('harness');
});
