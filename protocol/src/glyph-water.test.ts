import { expect, test } from 'vitest';
import { endDrops, freeSlot, videoRect, whiplashSheet, type Drop } from './glyph-water.ts';

const rect = (width: number, height: number, fit: Parameters<typeof videoRect>[2]): number[] => videoRect(width, height, fit, whiplashSheet).map(Math.round);

test('the fit of the clip: Fill covers the area, Fit shows the whole clip, and Width and Height match one side of the area', () => {
  expect(rect(1200, 1000, 'fit')).toEqual([0, 250, 1200, 500]);
  expect(rect(1200, 1000, 'width')).toEqual([0, 250, 1200, 500]);
  expect(rect(1200, 1000, 'fill')).toEqual([-744, 0, 2400, 1000]);
  expect(rect(1200, 1000, 'height')).toEqual([-744, 0, 2400, 1000]);
  expect(rect(2400, 500, 'fill')).toEqual([0, -250, 2400, 1000]);
  expect(rect(2400, 500, 'width')).toEqual([0, -250, 2400, 1000]);
  expect(rect(2400, 500, 'fit')).toEqual([600, 0, 1200, 500]);
  expect(rect(2400, 500, 'height')).toEqual([600, 0, 1200, 500]);
});

test('a ring keeps its place in the list while an older ring ends, because the place gives the edge of the ring its shape; a new ring takes the lowest free place, or the place of the oldest ring', () => {
  const drops: Array<Drop | null> = [null, null, null];
  const first: Drop = [300, 367, 0.5, 1];
  const second: Drop = [900, 367, 2.5, 1];
  drops[freeSlot(drops)] = first;
  drops[freeSlot(drops)] = second;
  expect(endDrops(drops, 3.6, 3.2)).toEqual([]);
  expect(endDrops(drops, 3.7, 3.2)).toEqual([first]);
  expect(drops).toEqual([null, second, null]);
  const third: Drop = [100, 100, 3.8, 1];
  drops[freeSlot(drops)] = third;
  drops[freeSlot(drops)] = [200, 200, 3.9, 1];
  expect(drops.slice(0, 2)).toEqual([third, second]);
  expect(freeSlot(drops)).toBe(1);
});
