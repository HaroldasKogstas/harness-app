import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createLeaving } from './leaving.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function start(hurry: Promise<unknown> | null) {
  const sent: string[] = [];
  const leaving = createLeaving({ quietMs: 20_000, keepMs: 500 });
  const done = vi.fn();
  void leaving.ask({ id: 7, send: (channel, leaves) => void sent.push(leaves === true ? `${channel} and leave` : channel) }, hurry).then(done);
  return { sent, leaving, done };
}

const never = new Promise<never>(() => {});

test('a window leaves at the quiet moment of its page, with the values of the page', async () => {
  const { sent, leaving, done } = start(never);
  expect(sent).toEqual(['new-page and leave']);
  await vi.advanceTimersByTimeAsync(12_000);
  expect(done).not.toHaveBeenCalled();
  leaving.kept(8, { filter: 'other page' });
  leaving.kept(7, { filter: 'parser' });
  await vi.advanceTimersByTimeAsync(0);
  expect(done).toHaveBeenCalledWith({ filter: 'parser' });
});

test('a page that is never quiet gives its values after 20 seconds, and a page that does not answer holds the window half a second more', async () => {
  const { sent, leaving, done } = start(never);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(sent).toEqual(['new-page and leave', 'keep-page']);
  leaving.kept(7, { filter: 'parser' });
  await vi.advanceTimersByTimeAsync(0);
  expect(done).toHaveBeenCalledWith({ filter: 'parser' });
  const hung = start(never);
  await vi.advanceTimersByTimeAsync(20_500);
  expect(hung.done).toHaveBeenCalledWith({});
});

test('a Full restart, and a Session host that goes away, wait for no quiet moment', async () => {
  const restart = start(null);
  expect(restart.sent).toEqual(['keep-page']);
  restart.leaving.kept(7, {});
  await vi.advanceTimersByTimeAsync(0);
  expect(restart.done).toHaveBeenCalledWith({});
  let gone = (): void => {};
  const swap = start(new Promise<void>((resolve) => void (gone = resolve)));
  gone();
  await vi.advanceTimersByTimeAsync(0);
  expect(swap.sent).toEqual(['new-page and leave', 'keep-page']);
});
