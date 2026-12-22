import { expect, test } from 'vitest';
import { elapsed, took } from './took.ts';

test('a finished time never shows 60 seconds', () => {
  expect([0.4, 374, 999.6, 8449, 9960, 59_400, 59_700, 119_700, 3_599_800, 4_320_000].map(took)).toEqual(['1ms', '374ms', '1.0s', '8.4s', '10s', '59s', '1m 0s', '2m 0s', '1h 0m', '1h 12m']);
});

test('a running time counts whole seconds', () => {
  expect([-5, 999, 59_999, 60_000, 3_725_000].map(elapsed)).toEqual(['0s', '0s', '59s', '1m 0s', '1h 2m']);
});
