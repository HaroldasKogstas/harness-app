import { afterEach, expect, test, vi } from 'vitest';
import { awaySeconds, isAway, watchAway } from './away.ts';

afterEach(() => vi.useRealTimers());

test('locked and idle are Away; active and unknown are not', () => {
  expect([isAway('active'), isAway('idle'), isAway('locked'), isAway('unknown')]).toEqual([false, true, true, false]);
});

test('the watcher reads the idle state of 5 minutes, follows lock and unlock at once, and reports only changes', () => {
  vi.useFakeTimers();
  let idleState: 'active' | 'idle' | 'locked' | 'unknown' = 'active';
  const asked: number[] = [];
  const handlers = new Map<string, () => void>();
  const monitor = {
    getSystemIdleState(seconds: number) {
      asked.push(seconds);
      return idleState;
    },
    on(event: 'lock-screen' | 'unlock-screen', handler: () => void) {
      handlers.set(event, handler);
      return monitor;
    },
    off(event: 'lock-screen' | 'unlock-screen') {
      handlers.delete(event);
      return monitor;
    },
  };
  const changes: boolean[] = [];
  const watcher = watchAway(monitor, (away) => changes.push(away));
  expect(watcher.away()).toBe(false);
  expect(asked[0]).toBe(awaySeconds);
  expect(awaySeconds).toBe(300);

  handlers.get('lock-screen')?.();
  expect(watcher.away()).toBe(true);
  handlers.get('unlock-screen')?.();
  expect(watcher.away()).toBe(false);

  idleState = 'idle';
  vi.advanceTimersByTime(10_000);
  vi.advanceTimersByTime(10_000);
  idleState = 'unknown';
  vi.advanceTimersByTime(10_000);
  expect(changes).toEqual([true, false, true, false]);

  watcher.stop();
  expect(handlers.size).toBe(0);
});

test('with the test switch HARNESS_TEST_NO_AWAY a test instance never reads the idle state and is never Away', () => {
  vi.useFakeTimers();
  const monitor = {
    getSystemIdleState: vi.fn(() => 'idle' as const),
    on: vi.fn(),
    off: vi.fn(),
  };
  const changes: boolean[] = [];
  const watcher = watchAway(monitor, (away) => changes.push(away), { HARNESS_TEST_NO_AWAY: '1' });
  vi.advanceTimersByTime(60_000);
  expect([watcher.away(), changes, monitor.getSystemIdleState.mock.calls.length, monitor.on.mock.calls.length]).toEqual([false, [], 0, 0]);
  watcher.stop();
});
