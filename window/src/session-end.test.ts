import { expect, test } from 'vitest';
import { createSessionEnd, holdSessionEnd } from './session-end.ts';

function fakes(visible: boolean) {
  const calls: string[] = [];
  return { calls, window: { isVisible: () => visible, showInactive: () => calls.push('showInactive') }, event: { preventDefault: () => calls.push('preventDefault') } };
}

test('after the Session host ends in a Windows shutdown, the window shell waits with its start until you cancel the shutdown', async () => {
  const end = createSessionEnd({ graceMs: 20, limitMs: 5000 });
  let settled = false;
  const wait = end.settled().then(() => (settled = true));
  end.asked();
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(settled).toBe(false);
  end.cancelled();
  await wait;
  expect(end.active()).toBe(false);
});

test('with no Windows shutdown, the window shell starts a crashed Session host after a short wait', async () => {
  const end = createSessionEnd({ graceMs: 20, limitMs: 60_000 });
  await end.settled();
  expect(end.active()).toBe(false);
});

test('a Windows shutdown while a Session is busy shows the hidden window without the focus and delays the end', () => {
  const { calls, window, event } = fakes(false);
  holdSessionEnd(1, window, event);
  expect(calls).toEqual(['showInactive', 'preventDefault']);
});

test('a Windows shutdown while a Session is busy and the window shows only delays the end', () => {
  const { calls, window, event } = fakes(true);
  holdSessionEnd(2, window, event);
  expect(calls).toEqual(['preventDefault']);
});

test('a Windows shutdown with no busy Session neither shows the window nor delays the end', () => {
  const { calls, window, event } = fakes(false);
  holdSessionEnd(0, window, event);
  expect(calls).toEqual([]);
});
