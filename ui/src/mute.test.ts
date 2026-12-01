import { expect, test } from 'vitest';
import { muteHint, muteHours, muteLeft } from './mute.ts';

const minute = 60_000;

test('the time left of a mute is in minutes up to 1 hour, then in whole hours rounded up, and none for a mute until you turn sounds on', () => {
  const now = 1_000_000;
  expect(muteLeft(now + 60 * minute, now)).toBe('60m');
  expect(muteLeft(now + 58 * minute - 1, now)).toBe('58m');
  expect(muteLeft(now + 10, now)).toBe('1m');
  expect(muteLeft(now - 10, now)).toBe('1m');
  expect(muteLeft(now + 61 * minute, now)).toBe('2h');
  expect(muteLeft(now + 240 * minute, now)).toBe('4h');
  expect(muteLeft(now + 30 * 60 * minute, now)).toBe('30h');
  expect(muteLeft(8_640_000_000_000_000, now)).toBeNull();
});

test('the hint says how to mute, or until when the sounds are muted', () => {
  expect(muteHint(null, 0)).toBe('Mute the sounds until you turn them on. Right-click for a time.');
  expect(muteHint(8_640_000_000_000_000, 0)).toBe('Sounds are muted. Click to turn sounds on.');
  expect(muteHint(60 * minute, 0)).toMatch(/^Sounds muted until .+\. Click to turn sounds on\.$/);
});

test('a custom mute takes a number of hours above 0 up to 999, also a part of an hour with a point or a comma', () => {
  expect(muteHours('8')).toBe(8);
  expect(muteHours(' 1.5 ')).toBe(1.5);
  expect(muteHours('0,5')).toBe(0.5);
  expect(muteHours('.5')).toBe(0.5);
  expect(muteHours('999')).toBe(999);
  expect(muteHours('0')).toBeNull();
  expect(muteHours('1000')).toBeNull();
  expect(muteHours('')).toBeNull();
  expect(muteHours('two')).toBeNull();
  expect(muteHours('-2')).toBeNull();
  expect(muteHours('1e2')).toBeNull();
});
