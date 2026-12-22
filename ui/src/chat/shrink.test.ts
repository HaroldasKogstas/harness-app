import { expect, test } from 'vitest';
import { boxFor, cropFor, shrinkPixels } from './shrink.ts';

const pixels = (...list: number[][]): Uint8ClampedArray => new Uint8ClampedArray(list.flat());

test('each pixel of a smaller picture is the mean of the part that it covers, also when the part ends inside a pixel', () => {
  const row = pixels([0, 0, 0, 255], [30, 0, 0, 255], [60, 0, 0, 255]);
  expect([...shrinkPixels(row, { width: 3, height: 1 }, { width: 1, height: 1 })]).toEqual([30, 0, 0, 255]);
  expect([...shrinkPixels(row, { width: 3, height: 1 }, { width: 2, height: 1 })]).toEqual([10, 0, 0, 255, 50, 0, 0, 255]);
  expect([...shrinkPixels(row, { width: 1, height: 3 }, { width: 1, height: 1 })]).toEqual([30, 0, 0, 255]);
  expect([...shrinkPixels(row, { width: 3, height: 1 }, { width: 3, height: 1 })]).toEqual([...row]);
});

test('a transparent pixel gives no color to its neighbor', () => {
  expect([...shrinkPixels(pixels([200, 100, 0, 255], [0, 0, 0, 0]), { width: 2, height: 1 }, { width: 1, height: 1 })]).toEqual([200, 100, 0, 128]);
});

test('a chip keeps its height and takes the width of the picture between its limits, and the crop is the middle of the picture', () => {
  expect(boxFor({ width: 2560, height: 1080 }, 60, 1, 16 / 9)).toEqual({ width: 107, height: 60 });
  expect(boxFor({ width: 400, height: 4000 }, 60, 1, 16 / 9)).toEqual({ width: 60, height: 60 });
  expect(boxFor({ width: 800, height: 600 }, 60, 1, 16 / 9)).toEqual({ width: 80, height: 60 });
  expect(cropFor({ width: 400, height: 200 }, { width: 50, height: 50 })).toEqual({ x: 100, y: 0, width: 200, height: 200 });
});
