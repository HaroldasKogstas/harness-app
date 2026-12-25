import { afterEach, expect, test, vi } from 'vitest';
import { againMs, createFaultReport, hiddenMs, pageRule, watchPage, type PageWatchOptions } from './page-watch.ts';

afterEach(() => void vi.useRealTimers());

test('a page is frozen after 5 seconds with no answer, and its picture stands still after 5 seconds with no frame; a sleep of the PC, a window out of view, and the first answers after a freeze start the count again', () => {
  const rule = pageRule();
  let now = 1_000_000;
  const seconds = (count: number, answer: 'frame' | 'no-frame' | null, inView = true): Array<string | null> =>
    Array.from({ length: count }, () => {
      now += 1000;
      const fault = rule.tick(now, inView);
      if (answer !== null) rule.answer(now, answer === 'frame');
      return fault === null ? null : `${fault.kind} ${fault.ms / 1000}`;
    });
  const none = (count: number): null[] => Array.from({ length: count }, () => null);

  expect(seconds(20, null)).toEqual(none(20));
  expect(seconds(20, 'frame')).toEqual(none(20));
  expect(seconds(6, null)).toEqual([...none(4), 'silent 5', 'silent 6']);
  expect(seconds(1, 'no-frame')).toEqual(['silent 7']);
  expect(seconds(6, 'no-frame')).toEqual([...none(4), 'still 5', 'still 6']);
  expect(seconds(1, 'frame')).toEqual(['still 7']);
  expect(seconds(20, 'no-frame', false)).toEqual(none(20));
  expect(seconds(4, 'no-frame')).toEqual(none(4));
  now += 8 * 3_600_000;
  expect(seconds(4, 'no-frame')).toEqual(none(4));
  rule.leave();
  expect(seconds(20, null)).toEqual(none(20));
});

function watched(change: Partial<PageWatchOptions> = {}) {
  const calls: string[] = [];
  const signals: AbortSignal[] = [];
  const answers: Array<(reload: boolean) => void> = [];
  const watch = watchPage({
    ask: () => {},
    skip: () => false,
    inView: () => true,
    shown: () => true,
    front: () => true,
    report: (fault) => calls.push(`report ${fault.kind}`),
    offer: (signal) => {
      calls.push('offer');
      signals.push(signal);
      return new Promise((resolve) => answers.push(resolve));
    },
    reload: () => calls.push('reload'),
    back: () => calls.push('back'),
    ...change,
  });
  return { watch, calls, signals, answers };
}

test('a frozen window in view gets one offer to reload after 15 seconds: Wait asks again after 30 seconds, and the offer goes away at the moment when the page answers', async () => {
  vi.useFakeTimers();
  const { watch, calls, signals, answers } = watched();
  watch.answer({ frame: true });
  await vi.advanceTimersByTimeAsync(14_000);
  expect(calls).toEqual(['report silent']);
  await vi.advanceTimersByTimeAsync(5000);
  expect(calls).toEqual(['report silent', 'offer']);
  answers[0]?.(false);
  await vi.advanceTimersByTimeAsync(againMs - 2000);
  expect(calls.filter((call) => call === 'offer')).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(3000);
  expect(calls.filter((call) => call === 'offer')).toHaveLength(2);
  expect(signals[1]?.aborted).toBe(false);
  watch.answer({ frame: true });
  expect(watch.frozen()).toBe(false);
  expect(signals[1]?.aborted).toBe(true);
  expect(calls.at(-1)).toBe('back');
  expect(calls).not.toContain('reload');
  watch.stop();
});

test('a page that answers with no new picture is no longer silent, and the count of its picture goes on', async () => {
  vi.useFakeTimers();
  const { watch, calls } = watched();
  watch.answer({ frame: true });
  await vi.advanceTimersByTimeAsync(6000);
  expect(watch.frozen()).toBe(true);
  watch.answer({ frame: false });
  expect(watch.frozen()).toBe(false);
  for (let second = 0; second < 6; second++) {
    await vi.advanceTimersByTimeAsync(1000);
    watch.answer({ frame: false });
  }
  expect(calls).toEqual(['report silent', 'back', 'report still']);
  watch.stop();
});

test('a frozen window that is hidden reloads with no question after 30 seconds', async () => {
  vi.useFakeTimers();
  const { watch, calls } = watched({ shown: () => false, inView: () => false });
  watch.answer({ frame: true });
  await vi.advanceTimersByTimeAsync(hiddenMs - 2000);
  expect(calls).toEqual(['report silent']);
  await vi.advanceTimersByTimeAsync(4000);
  expect(calls).toEqual(['report silent', 'reload']);
  watch.stop();
});

test('a frozen window without the focus asks nothing, so no dialog takes the focus of other work, and it asks when you click on it', async () => {
  vi.useFakeTimers();
  let front = false;
  const { watch, calls } = watched({ front: () => front });
  watch.answer({ frame: true });
  await vi.advanceTimersByTimeAsync(20_000);
  expect(calls).toEqual(['report silent']);
  front = true;
  await vi.advanceTimersByTimeAsync(1000);
  expect(calls).toEqual(['report silent', 'offer']);
  watch.stop();
});

test('a page that waits gets a new graphics process, one for all windows and at most two times in 10 minutes; a page that works keeps it, and so does a page that answers again', async () => {
  const killed: number[] = [];
  let graphics = 100;
  const lines: Array<Record<string, unknown>> = [];
  let seconds = 0;
  const report = createFaultReport({
    metrics: () => [
      { pid: graphics, type: 'GPU', cpu: { percentCPUUsage: 0 }, memory: { workingSetSize: 2048 } },
      { pid: 8, type: 'Tab', cpu: { percentCPUUsage: 0, cumulativeCPUUsage: 3 }, memory: { workingSetSize: 4096 } },
      { pid: 9, type: 'Tab', cpu: { percentCPUUsage: 100, cumulativeCPUUsage: seconds++ }, memory: { workingSetSize: 4096 } },
    ],
    kill(pid) {
      killed.push(pid);
      setTimeout(() => graphics++, 100);
    },
    facts: () => Promise.resolve(null),
    log: (event, data = {}) => lines.push({ event, ...data }),
  });
  const page = (pid: number, frozen = true) => ({ window: 'main', pid, stack: () => new Promise<string>(() => {}), frozen: () => frozen });

  await report(page(9), { kind: 'silent', ms: 5000 }, 'chat-view');
  await report(page(8, false), { kind: 'silent', ms: 5000 }, 'chat-view');
  expect(lines.map((line) => line.cause)).toEqual(['works', 'waits']);
  expect(killed).toEqual([]);

  const still = (): Promise<void> => report(page(8), { kind: 'still', ms: 5000 }, 'chat-view');
  const first = still();
  await new Promise((resolve) => setTimeout(resolve, 500));
  await Promise.all([first, still(), still()]);
  expect(killed).toEqual([100]);
  expect(lines.at(-1)?.cause).toBe('no-frame');
  await still();
  await still();
  expect(killed).toEqual([100, 101]);
}, 20_000);

test('on a PC with no free processor time, a page that waits keeps its graphics process until the second report, because it can wait for its turn', async () => {
  const killed: number[] = [];
  const report = createFaultReport({
    metrics: () => [
      { pid: 100, type: 'GPU', cpu: { percentCPUUsage: 0 }, memory: { workingSetSize: 2048 } },
      { pid: 8, type: 'Tab', cpu: { percentCPUUsage: 0, cumulativeCPUUsage: 3 }, memory: { workingSetSize: 4096 } },
    ],
    kill: (pid) => killed.push(pid),
    facts: () => Promise.resolve({ shutdown: null, system: { t: Date.now(), cpu: { use: 100 } } } as unknown as Awaited<ReturnType<Parameters<typeof createFaultReport>[0]['facts']>>),
    log: () => {},
  });
  const page = { window: 'main', pid: 8, stack: () => Promise.resolve(''), frozen: () => true };
  await report(page, { kind: 'silent', ms: 5000 }, '');
  expect(killed).toEqual([]);
  await report(page, { kind: 'silent', ms: 35_000 }, '');
  expect(killed).toEqual([100]);
});
