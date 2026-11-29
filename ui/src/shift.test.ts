import { expect, test } from 'vitest';
import { between } from './shift.tsx';

test('a number counts from the old text to the new text in the same shape, and a text of another shape does not count', () => {
  expect(between('617k / 1M', '42k / 1M', 0)).toBe('617k / 1M');
  expect(between('617k / 1M', '42k / 1M', 1)).toBe('42k / 1M');
  expect(between('Turn 74 of 74', 'Turn 2 of 10', 0.5)).toBe('Turn 11 of 18');
  expect(between('33.4 s', '12.0 s', 0)).toBe('33.4 s');
  expect(between('1,200 total', '3,400 total', 1)).toBe('3,400 total');
  expect(between('1,200 total', '3,400 total', 0)).toBe('1,200 total');
  expect(between('16:27', '09:05', 0)).toBe('16:27');
  expect(between('16:27', '09:05', 1)).toBe('09:05');
  expect(between('617k', '1.2M', 0.5)).toBeNull();
  expect(between('Idle', 'Running', 0.5)).toBeNull();
});
