import { expect, test } from 'vitest';
import { inSlices } from './slices.ts';

function* work(steps: number, ms: number): Generator<void, string> {
  for (let step = 0; step < steps; step++) {
    const until = performance.now() + ms;
    while (performance.now() < until) continue;
    yield;
  }
  return 'done';
}

test('long work lets other work run between its steps, and gives its result', async () => {
  let turns = 0;
  const timer = setInterval(() => turns++, 1);
  const result = await inSlices(work(12, 5));
  clearInterval(timer);
  expect(result).toBe('done');
  expect(turns).toBeGreaterThanOrEqual(2);
});

test('short work ends before another task runs', async () => {
  let ran = false;
  const timer = setImmediate(() => (ran = true));
  await inSlices(work(3, 0));
  clearImmediate(timer);
  expect(ran).toBe(false);
});
