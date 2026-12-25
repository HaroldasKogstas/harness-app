import { expect, test } from 'vitest';
import { createAlive } from './alive.ts';

function run() {
  let now = 0;
  const alive = createAlive(() => now);
  alive.opened();
  const seconds = (count: number, each: () => void = () => {}): Array<string | null> => {
    const seen: Array<string | null> = [];
    for (let i = 0; i < count; i += 1) {
      now += 1000;
      each();
      seen.push(alive.tick());
    }
    return seen;
  };
  return { alive, seconds, jump: (ms: number) => (now += ms) };
}

test('a quiet line is asked after 5 s, and it is lost when no answer comes in 5 s more', () => {
  const { alive, seconds } = run();
  expect(seconds(10)).toEqual([null, null, null, null, 'ask', null, null, null, null, 'lost']);
  alive.opened();
  seconds(5);
  alive.heard();
  alive.answered();
  expect(seconds(5)).toEqual([null, null, null, null, 'ask']);
});

test('a line with messages is not asked, and a command asks at once', () => {
  const { alive, seconds } = run();
  expect(seconds(20, () => alive.heard()).every((step) => step === null)).toBe(true);
  alive.asks();
  expect(seconds(5)).toEqual([null, null, null, null, 'lost']);
});

test('each lost line doubles the wait, so a slow line can still bring a large chat, and a quick answer sets it back', () => {
  const { alive, seconds } = run();
  expect(seconds(10).at(-1)).toBe('lost');
  alive.opened();
  expect(seconds(15).indexOf('lost')).toBe(14);
  alive.opened();
  expect(seconds(25).indexOf('lost')).toBe(24);
  alive.opened();
  seconds(5);
  alive.heard();
  alive.answered();
  expect(seconds(10)).toEqual([null, null, null, null, 'ask', null, null, null, null, 'lost']);
});

test('while other messages still come, a late answer does not end the line', () => {
  const { alive, seconds } = run();
  alive.asks();
  expect(seconds(12, () => alive.heard())).not.toContain('lost');
});

test('when the clock of this PC goes back two hours, the line is asked at once, and a line with no answer is still lost', () => {
  const { alive, seconds, jump } = run();
  jump(7_200_000);
  alive.opened();
  seconds(3);
  jump(-7_200_000);
  expect(seconds(4)).toEqual(['ask', null, null, 'lost']);
  alive.opened();
  expect(seconds(5)).toEqual([null, null, null, null, 'ask']);
});

test('after a sleep of the PC the line is asked at once and gets only a short time', () => {
  const { alive, seconds, jump } = run();
  seconds(3);
  jump(600_000);
  expect(seconds(4)).toEqual(['ask', null, null, 'lost']);
  const second = run();
  second.alive.wakes();
  expect(second.seconds(3)).toEqual([null, null, 'lost']);
});
