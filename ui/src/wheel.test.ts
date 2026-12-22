import { expect, test } from 'vitest';
import { notchesOf, setWheelZoom } from './wheel.ts';

test('one notch of the wheel counts as one at each window zoom, because the zoom of the window makes its pixels smaller', () => {
  expect(notchesOf({ deltaY: -100 })).toBe(-1);
  setWheelZoom(1.1);
  expect(notchesOf({ deltaY: 90.909 })).toBeCloseTo(1, 3);
  setWheelZoom(0.8);
  expect(notchesOf({ deltaY: 125 })).toBeCloseTo(1);
  setWheelZoom(1);
});
