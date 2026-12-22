import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { batchFrames, onFrame, runFrames } from './frames.ts';

const refresh = 1000 / 120;
let asked = 0;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  asked = 0;
  vi.stubGlobal('requestAnimationFrame', (run: (time: number) => void) => {
    asked++;
    const now = performance.now();
    return setTimeout(() => run(performance.now()), refresh - (now % refresh)) as unknown as number;
  });
  vi.stubGlobal('cancelAnimationFrame', (frame: number) => clearTimeout(frame));
});

afterEach(() => {
  batchFrames((draw) => draw());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test('all drawings of the window draw in the same frame, about 30 times in a second on a 120 Hz screen, a slow drawing takes some of these frames, and no frame runs when none is left', () => {
  const frames: string[][] = [];
  batchFrames((draw) => {
    frames.push([]);
    draw();
  });
  const stopFast = onFrame(() => frames.at(-1)?.push('fast'));
  vi.advanceTimersByTime(13);
  const stopOther = onFrame(() => frames.at(-1)?.push('other'));
  const stopSlow = onFrame(() => frames.at(-1)?.push('slow'), 400);
  vi.advanceTimersByTime(2000);

  const count = (name: string): number => frames.filter((frame) => frame.includes(name)).length;
  expect(count('fast')).toBeGreaterThanOrEqual(54);
  expect(count('fast')).toBeLessThanOrEqual(62);
  expect(frames.filter((frame) => frame.includes('fast') !== frame.includes('other')).length).toBeLessThanOrEqual(1);
  expect(count('slow')).toBeGreaterThanOrEqual(4);
  expect(count('slow')).toBeLessThanOrEqual(5);
  expect(frames.every((frame) => frame.length > 0)).toBe(true);
  expect(asked).toBe(frames.length);

  stopFast();
  stopOther();
  stopSlow();
  const before = asked;
  vi.advanceTimersByTime(1000);
  expect(asked).toBe(before);
});

test('a window in the tray or minimized asks for no frame, and the drawings go on when it shows again', () => {
  let drawn = 0;
  const stop = onFrame(() => drawn++);
  vi.advanceTimersByTime(500);
  runFrames(false);
  const before = drawn;
  const hidden = asked;
  const stopOther = onFrame(() => drawn++);
  vi.advanceTimersByTime(5000);
  expect([drawn, asked]).toEqual([before, hidden]);
  runFrames(true);
  vi.advanceTimersByTime(500);
  expect(drawn).toBeGreaterThan(before + 20);
  stop();
  stopOther();
});

test('slow drawings that start at different times draw in the same frames, and none draws less often than its own pace', () => {
  let frames = 0;
  batchFrames((draw) => {
    frames++;
    draw();
  });
  const counts = [0, 0, 0, 0];
  const stops = [120, 120, 120, 400].map((gap, index) => {
    vi.advanceTimersByTime(29);
    return onFrame(() => counts[index]!++, gap);
  });
  vi.advanceTimersByTime(1000);
  frames = 0;
  counts.fill(0);
  vi.advanceTimersByTime(6000);
  expect(frames).toBeLessThanOrEqual(51);
  expect(Math.min(...counts.slice(0, 3))).toBeGreaterThanOrEqual(45);
  expect(counts[3]).toBeGreaterThanOrEqual(14);
  for (const stop of stops) stop();
});
