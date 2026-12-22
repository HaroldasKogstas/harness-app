import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { batchFrames, drawSoon, frameMs, framePace, onFrame, runFrames } from './frames.ts';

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

test('a draw that data asks for waits for the next frame, and none runs while no frame comes', () => {
  const drawn: string[] = [];
  const first = (): void => void drawn.push('first');
  drawSoon(first);
  drawSoon(first);
  const cancel = drawSoon(() => drawn.push('canceled'));
  drawSoon(() => {
    drawn.push('second');
    cancel();
  });
  drawSoon(() => cancel());
  cancel();
  expect([drawn, asked]).toEqual([[], 1]);
  vi.advanceTimersByTime(20);
  expect([drawn, asked]).toEqual([['first', 'second'], 1]);

  vi.stubGlobal('requestAnimationFrame', () => ++asked);
  for (let sample = 0; sample < 50; sample++) {
    drawSoon(first);
    vi.advanceTimersByTime(1000);
  }
  expect([drawn, asked]).toEqual([['first', 'second'], 2]);
  runFrames(false);
  vi.stubGlobal('requestAnimationFrame', (run: (time: number) => void) => setTimeout(() => run(performance.now()), refresh));
  runFrames(true);
  vi.advanceTimersByTime(20);
  expect(drawn).toEqual(['first', 'second', 'first']);
});

test('a draw that a drawing asks for runs in the same frame, and a draw that asks for itself runs one time in a frame', () => {
  const drawn: string[] = [];
  const again = (): void => {
    drawn.push('again');
    drawSoon(again);
  };
  const stop = onFrame(() => {
    drawn.push('drawing');
    if (drawn.length === 1) drawSoon(() => drawn.push('its layer'));
  });
  vi.advanceTimersByTime(45);
  expect(drawn.slice(0, 2)).toEqual(['drawing', 'its layer']);
  stop();
  drawn.length = 0;
  asked = 0;
  const cancel = drawSoon(again);
  vi.advanceTimersByTime(100);
  expect(drawn.length).toBeGreaterThan(5);
  expect(drawn.length).toBe(asked - 1);
  cancel();
});

test('the drawings step back when their frames come late for some seconds, and they come back when the frames are on time again', () => {
  const pace = framePace();
  const after = (wait: number, count: number): boolean[] => Array.from({ length: count }, () => pace(wait));
  expect(after(8, 200).includes(true)).toBe(false);
  expect(after(60_000, 1)).toEqual([false]);
  expect(after(8, 60).includes(true)).toBe(false);
  const late = after(300, 12);
  expect([late.indexOf(true), late.at(-1)]).toEqual([9, true]);
  expect(after(8, 5).at(-1)).toBe(true);
  expect(after(300, 1)).toEqual([true]);
  const back = after(8, 6);
  expect([back.indexOf(false), back.at(-1)]).toEqual([5, false]);
});

test('with late frames the drawings draw 2 times in a second, and then about 30 times again', () => {
  let wait = 250;
  vi.stubGlobal('requestAnimationFrame', (run: (time: number) => void) => setTimeout(() => run(performance.now()), wait));
  let drawn = 0;
  const stop = onFrame(() => drawn++);
  vi.advanceTimersByTime(6000);
  drawn = 0;
  vi.advanceTimersByTime(6000);
  expect(drawn).toBeGreaterThanOrEqual(7);
  expect(drawn).toBeLessThanOrEqual(13);
  wait = 8;
  vi.advanceTimersByTime(5000);
  drawn = 0;
  vi.advanceTimersByTime(3000);
  expect(drawn).toBeGreaterThan(3000 / frameMs - 12);
  stop();
});
