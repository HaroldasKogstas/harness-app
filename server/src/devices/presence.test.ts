import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createPresence, presenceMs, type PingSocket } from './presence.ts';

beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));

afterEach(() => vi.useRealTimers());

function presence() {
  const seen: number[] = [];
  let changes = 0;
  const made = createPresence({ seen: (_deviceId, at) => seen.push(at) });
  made.subscribe(() => (changes += 1));
  return { made, seen, changes: () => changes };
}

function answering(there: () => boolean = () => true): PingSocket {
  const answers = new Set<() => void>();
  return { on: (_event, listener) => answers.add(listener), ping: () => there() && answers.forEach((answer) => answer()) };
}

test('a phone is online after a signed request, and offline when no request follows', () => {
  const { made, seen, changes } = presence();
  expect(made.online('phone')).toBe(false);
  made.used('phone');
  expect([made.online('phone'), changes(), seen]).toEqual([true, 1, [1_000_000]]);
  vi.advanceTimersByTime(50_000);
  made.used('phone');
  vi.advanceTimersByTime(presenceMs - 1);
  expect(made.online('phone')).toBe(true);
  vi.advanceTimersByTime(1);
  expect([made.online('phone'), changes(), seen]).toEqual([false, 2, [1_000_000, 1_050_000]]);
});

test('an open remote window keeps a phone online, and its close is the last time that the phone was seen', () => {
  const { made, seen } = presence();
  const close = made.opened('phone', answering());
  vi.advanceTimersByTime(presenceMs * 3);
  expect(made.online('phone')).toBe(true);
  close();
  close();
  expect(seen.at(-1)).toBe(1_000_000 + presenceMs * 3);
  expect(made.online('phone')).toBe(true);
  vi.advanceTimersByTime(presenceMs);
  expect(made.online('phone')).toBe(false);
});

test('a phone whose open window answers no ping goes offline', () => {
  const { made, seen } = presence();
  let there = true;
  const close = made.opened('phone', answering(() => there));
  vi.advanceTimersByTime(presenceMs * 4);
  expect(made.online('phone')).toBe(true);
  const gone = Date.now();
  there = false;
  vi.advanceTimersByTime(presenceMs);
  expect([made.online('phone'), (seen.at(-1) ?? 0) <= gone]).toEqual([false, true]);
  close();
  expect(made.online('phone')).toBe(false);
});

test('many requests write the last time at most one time in a minute', () => {
  const { made, seen } = presence();
  for (let count = 0; count < 120; count += 1) {
    made.used('phone');
    vi.advanceTimersByTime(1_000);
  }
  expect(seen).toEqual([1_000_000, 1_060_000]);
});

test('a window that closes after the stop writes nothing, because the side store is closed then', () => {
  const { made, seen } = presence();
  const close = made.opened('phone', answering());
  made.close();
  vi.advanceTimersByTime(1_000);
  close();
  made.used('phone');
  expect(seen).toEqual([1_000_000]);
});
