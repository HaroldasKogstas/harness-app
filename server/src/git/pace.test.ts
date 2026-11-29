import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { RepoChange } from '@harness/extension-api';
import { createPace } from './pace.ts';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test('1,000 events in a burst make one refresh with their flags', async () => {
  const refresh = vi.fn(async (_change: RepoChange) => ({ changed: true }));
  const pace = createPace(refresh);
  for (let index = 0; index < 1000; index++) pace.event(index % 2 === 0 ? { tree: true } : { index: true });
  await vi.advanceTimersByTimeAsync(299);
  expect(refresh).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledWith({ tree: true, index: true, head: false, refs: false, state: false, forced: false });
  pace.stop();
});

test('after three refreshes in a row with the same result, the gap doubles each time up to 60 s', async () => {
  const start = Date.now();
  const times: number[] = [];
  const pace = createPace(async () => {
    times.push(Date.now() - start);
    pace.event({ tree: true });
    return { changed: false };
  });
  pace.event({ tree: true });
  await vi.advanceTimersByTimeAsync(200_000);
  pace.stop();
  expect(times.slice(0, 9)).toEqual([300, 2300, 4300, 8300, 16_300, 32_300, 64_300, 124_300, 184_300]);
});
