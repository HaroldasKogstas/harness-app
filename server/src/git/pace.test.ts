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

test('while a build writes into an ignored folder, a commit, a stage, and a change of another file are read in 2 s, and the build alone makes the gap longer', async () => {
  const start = Date.now();
  const times: number[] = [];
  let news = false;
  const pace = createPace(async () => {
    times.push(Date.now() - start);
    const changed = news;
    news = false;
    return { changed };
  });
  let line = 0;
  const build = async (ms: number, until = (): boolean => false): Promise<void> => {
    for (let at = 0; at < ms && !until(); at += 300) {
      line += 1;
      pace.event({ tree: true }, line % 2 === 0 ? 'dist\\out.log' : `dist\\part-${line}.js`);
      await vi.advanceTimersByTimeAsync(300);
    }
  };
  const lateBy = async (flags: Parameters<typeof pace.event>[0], file: string): Promise<number> => {
    const [before, at] = [times.length, Date.now() - start];
    news = true;
    pace.event(flags, file);
    await build(60_000, () => times.length > before);
    return (times[before] ?? Infinity) - at;
  };

  await build(90_000);
  expect(times.length).toBeLessThan(11);
  for (const [flags, file] of [[{ refs: true, head: true }, ':heads\\main'], [{ index: true }, ':index'], [{ tree: true }, 'src\\lamp.ts']] as const) {
    expect(await lateBy(flags, file)).toBeLessThanOrEqual(2000);
    await build(90_000);
  }
  expect(times.length).toBeLessThan(44);
  pace.stop();
});

test('a file whose change changed nothing one time is read at once again after it did change something', async () => {
  const times: number[] = [];
  let news = false;
  const pace = createPace(async () => {
    times.push(Date.now());
    return { changed: news };
  });
  const noisy = async (ms: number): Promise<void> => {
    for (let at = 0; at < ms; at += 300) {
      pace.event({ tree: true }, 'server.log');
      await vi.advanceTimersByTimeAsync(300);
    }
  };
  pace.event({ tree: true }, 'src\\lamp.ts');
  await noisy(70_000);
  news = true;
  pace.event({ tree: true }, 'src\\lamp.ts');
  await noisy(60_000);
  news = false;
  await noisy(70_000);
  const before = times.length;
  const at = Date.now();
  pace.event({ tree: true }, 'src\\lamp.ts');
  await noisy(3000);
  expect((times[before] ?? Infinity) - at).toBeLessThanOrEqual(2000);
  pace.stop();
});
