import { expect, test } from 'vitest';
import { holdSessionEnd } from './session-end.ts';

function fakes(visible: boolean) {
  const calls: string[] = [];
  return { calls, window: { isVisible: () => visible, showInactive: () => calls.push('showInactive') }, event: { preventDefault: () => calls.push('preventDefault') } };
}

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
