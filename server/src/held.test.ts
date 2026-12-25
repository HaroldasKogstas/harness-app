import { expect, test, vi } from 'vitest';
import { createHeldMarks, largeAnswerMs, type Outcome } from './held.ts';

const gate = () => {
  let open: (stays: boolean) => void = () => {};
  const stays = new Promise<boolean>((resolve) => (open = resolve));
  return { stays, open };
};

test('a command that comes two times runs one time, also while its first run is on its way', async () => {
  const marks = createHeldMarks();
  const wait = gate();
  let runs = 0;
  const run = async (): Promise<Outcome> => {
    runs += 1;
    return { stays: wait.stays };
  };
  const first = marks.take('page:1', run);
  await first.started;
  let second = false;
  const again = marks.take('page:1', run).done.then(() => (second = true));
  await Promise.resolve();
  expect([runs, second]).toEqual([1, false]);
  wait.open(true);
  await Promise.all([first.done, again]);
  await marks.take('page:1', run).done;
  await marks.take('page:2', run).done;
  expect([runs, second]).toEqual([2, true]);
});

test('a command that did not go through runs again when it comes again', async () => {
  const marks = createHeldMarks();
  const wait = gate();
  const outcomes: Outcome[] = [{ stays: wait.stays }, { stays: true }];
  let runs = 0;
  const run = async (): Promise<Outcome> => outcomes[runs++] ?? { stays: true };
  const first = marks.take('page:1', run);
  const again = marks.take('page:1', run);
  wait.open(false);
  await Promise.all([first.done, again.done]);
  expect(runs).toBe(2);
  await marks.take('page:1', run).done;
  expect(runs).toBe(2);
});

test('a run that fails gives its mark free, and the oldest marks go first', async () => {
  const marks = createHeldMarks(2);
  let runs = 0;
  const run = async (): Promise<Outcome> => {
    runs += 1;
    if (runs === 1) throw new Error('made up');
    return { stays: true };
  };
  const first = marks.take('a', run);
  await first.started.catch(() => {});
  await first.done;
  for (const mark of ['a', 'b', 'c', 'c', 'b', 'a']) await marks.take(mark, run).done;
  expect(runs).toBe(5);
});

test('the answer of a command whose window went away stays for the next socket, also when it comes after that socket opened, and a large answer only for a minute', async () => {
  vi.useFakeTimers();
  const marks = createHeldMarks();
  const answer = (call: number) => ({ type: 'ext-result', call, output: 'done' }) as const;
  const got: unknown[] = [];
  let runs = 0;
  const run = (call: number, size: number) => async (): Promise<Outcome> => {
    runs += 1;
    marks.give(`page:${call}`, answer(call), size);
    return { stays: true };
  };
  await marks.take('page:1', run(1, 20)).done;
  marks.wait('page:1', (message) => got.push(message));
  await marks.take('page:2', async () => ({ stays: true })).done;
  marks.wait('page:2', (message) => got.push(message));
  expect(got).toEqual([answer(1)]);
  marks.give('page:2', answer(2), 20);
  expect(got).toEqual([answer(1), answer(2)]);
  await marks.take('page:3', run(3, 1_000_000)).done;
  expect([marks.has('page:1'), marks.has('page:3')]).toEqual([true, true]);
  vi.advanceTimersByTime(largeAnswerMs);
  expect([marks.has('page:1'), marks.has('page:3'), runs]).toEqual([true, false, 2]);
  vi.useRealTimers();
});
