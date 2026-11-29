import { expect, test } from 'vitest';
import { videoRect } from './glyph-water.ts';

const rect = (width: number, height: number, fit: Parameters<typeof videoRect>[2]): number[] => videoRect(width, height, fit).map(Math.round);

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
