import { expect, test } from 'vitest';
import { giveWay, paneSize, savedValue, type PaneRule } from './panes.ts';

test('the panes give way in their order down to their least size, and then share the room by their least sizes', () => {
  expect(giveWay(1600, [480, 300], [280, 200], 360)).toEqual([480, 300]);
  expect(giveWay(1000, [480, 300], [280, 200], 360)).toEqual([340, 300]);
  expect(giveWay(900, [480, 300], [280, 200], 360)).toEqual([280, 260]);
  expect(giveWay(700, [480, 300], [280, 200], 360)).toEqual([233, 166]);
  expect(giveWay(0, [480], [280], 360)).toEqual([0]);
  expect(giveWay(1000, [100], [200], 360)).toEqual([200]);
});

test('a pane size in pixels or as a share keeps the least sizes of both sides, and a natural size stays open', () => {
  const files: PaneRule = { unit: 'px', initial: 340, least: 220, restLeast: 240 };
  expect(paneSize(files, null, 1500)).toBe(340);
  expect(paneSize(files, 900, 1500)).toBe(900);
  expect(paneSize(files, 1400, 1500)).toBe(1260);
  expect(paneSize(files, 900, 500)).toBe(260);
  expect(paneSize(files, 900, null)).toBe(900);
  const lists: PaneRule = { unit: 'share', initial: 0.5, least: 56, restLeast: 56 };
  expect(paneSize(lists, null, 600)).toBe(300);
  expect(paneSize(lists, 0.95, 600)).toBe(544);
  expect(paneSize(lists, 0.3, null)).toBeNull();
  expect(paneSize({ unit: 'px', initial: null, least: 124, restLeast: 120 }, null, 800)).toBeNull();
  expect(savedValue(lists, 150, 600)).toBe(0.25);
  expect(savedValue(files, 412.6, 1500)).toBe(413);
});
