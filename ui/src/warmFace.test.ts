import { expect, test } from 'vitest';
import { cacheMs, clockOf, type KeepWarmView } from '@harness/protocol/keep-warm';
import { blockedState, countdown, fitWidth, warmFace } from './warmFace.ts';

const now = Date.UTC(2026, 0, 5, 10, 0, 0);
const minute = 60_000;
const view = (patch: Partial<KeepWarmView>): KeepWarmView => ({ until: now + 10 * 60 * minute, minutes: 55, next: null, cacheAt: now - minute, blocked: null, ...patch });
const pick = (face: ReturnType<typeof warmFace>) => [face.on, face.lead, face.end, face.tone, face.wait];

test('the countdown is m:ss under one hour and hours with minutes above', () => {
  expect(countdown(54 * minute + 11_200)).toBe('54:12');
  expect(countdown(9 * minute + 5000)).toBe('9:05');
  expect(countdown(60 * minute - 1)).toBe('60:00');
  expect(countdown(60 * minute)).toBe('1h 00m');
  expect(countdown(65 * minute - 30_000)).toBe('1h 05m');
  expect(countdown(-5)).toBe('0:00');
});

test('off shows the time that a live cache has left, red in the last 2 minutes, and nothing with a cold cache', () => {
  expect(pick(warmFace(undefined, now - 17 * minute - 49_500, now, 10, 55))).toEqual([false, '42:11', '', 'faint', 500]);
  expect(pick(warmFace(undefined, now - cacheMs + 2 * minute, now, 10, 55))).toEqual([false, '2:00', '', 'urgent', 1000]);
  expect(pick(warmFace(undefined, now - cacheMs, now, 10, 55))).toEqual([false, '', '', 'faint', null]);
  expect(pick(warmFace(undefined, null, now, 10, 55))).toEqual([false, '', '', 'faint', null]);
  expect(warmFace(undefined, now - 18 * minute, now, 10, 55).hover).toBe('The cache of this Session ends in 42 minutes. Click to keep it warm: a ping each 55 minutes for 10 hours.');
  expect(warmFace(undefined, null, now, 1, 30).hover).toBe('Keep warm: a ping each 30 minutes for 1 hour keeps the cache of this Session.');
});

test('on shows the next ping and the end, or a short state', () => {
  const end = `until ${clockOf(now + 10 * 60 * minute, now)}`;
  expect(pick(warmFace(view({ next: now + 54 * minute + 11_200 }), null, now, 10, 55))).toEqual([true, 'ping in 54:12', end, 'on', 200]);
  expect(pick(warmFace(view({ next: now + 2 * 60 * minute + 30_000 }), null, now, 10, 55))).toEqual([true, 'ping in 2h 01m', end, 'on', 30_000]);
  expect(pick(warmFace(view({}), null, now, 10, 55))).toEqual([true, 'no more pings', end, 'on', null]);
  expect(pick(warmFace(view({ blocked: 'the Session works' }), null, now, 10, 55))).toEqual([true, 'after this Turn', end, 'blocked', null]);
  expect(warmFace(view({ until: now + 30 * 60 * minute }), null, now, 10, 55).end).toBe(`until ${clockOf(now + 30 * 60 * minute, now)}`);
});

test('a block reason becomes a short state by its cause', () => {
  expect(['the cache is cold, so Keep warm waits for your next Prompt', 'the context is near the point of the Auto-compact window, so a ping would compact the Session', 'the Engine did not report the point of the Auto-compact window, so a ping could compact the Session', 'the 5-hour limit is at 90 % or more', 'the Session waits for a Limit reset', 'the Session waits for your answer', 'a Full restart waits', 'the Claude app has this Session open', 'something new'].map(blockedState)).toEqual([
    'cache cold',
    'context full',
    'point unknown',
    'limit',
    'limit',
    'waits for you',
    'restart waits',
    'open in the app',
    'no ping now',
  ]);
});

test('the text gives way by the end part first, then all of it', () => {
  expect(fitWidth(180, 80, Infinity)).toBe(180);
  expect(fitWidth(180, 80, 150)).toBe(100);
  expect(fitWidth(180, 80, 90)).toBe(0);
  expect(fitWidth(40, 0, 30)).toBe(0);
});
