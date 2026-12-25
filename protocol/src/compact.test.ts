import { expect, test } from 'vitest';
import { compactLabel, compactSize, compactWindowOf, parseCompactWindow } from './compact.ts';

test('a size parses from k, m, a plain number, or auto, and a size outside 100k to 1M or a bad text gives null', () => {
  expect(parseCompactWindow('400k')).toBe(400_000);
  expect(parseCompactWindow(' 1m ')).toBe(1_000_000);
  expect(parseCompactWindow('1M')).toBe(1_000_000);
  expect(parseCompactWindow('0.5m')).toBe(500_000);
  expect(parseCompactWindow('450000')).toBe(450_000);
  expect(parseCompactWindow('450,000')).toBe(450_000);
  expect(parseCompactWindow('300')).toBe(300_000);
  expect(parseCompactWindow('99')).toBeNull();
  expect(parseCompactWindow('AUTO')).toBe('auto');
  expect(parseCompactWindow('100k')).toBe(100_000);
  expect(parseCompactWindow('99999')).toBeNull();
  expect(parseCompactWindow('50k')).toBeNull();
  expect(parseCompactWindow('1.5m')).toBeNull();
  expect(parseCompactWindow('')).toBeNull();
  expect(parseCompactWindow('big')).toBeNull();
  expect(parseCompactWindow('400 kb')).toBeNull();
});

test('a size shows in k under one million and in M from there, and auto shows as Auto', () => {
  expect(compactSize(967_000)).toBe('967k');
  expect(compactSize(400_000)).toBe('400k');
  expect(compactSize(999_600)).toBe('1M');
  expect(compactSize(1_000_000)).toBe('1M');
  expect(compactLabel('auto')).toBe('Auto');
  expect(compactLabel(450_000)).toBe('450k');
});

test('the value of a Session wins over the global value, and a Session with no value follows the global value', () => {
  expect(compactWindowOf(400_000, 1_000_000)).toBe(400_000);
  expect(compactWindowOf('auto', 1_000_000)).toBe('auto');
  expect(compactWindowOf(null, 1_000_000)).toBe(1_000_000);
  expect(compactWindowOf(null, 'auto')).toBe('auto');
});
