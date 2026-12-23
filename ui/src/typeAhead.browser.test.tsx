import { afterEach, expect, test } from 'vitest';
import { heldKey, holdKeys, releaseKeys, releaseSoon } from './typeAhead.ts';

const route = (event: KeyboardEvent): void => void heldKey(event);
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

afterEach(() => {
  releaseKeys();
  window.removeEventListener('keydown', route, true);
  document.body.replaceChildren();
});

test('a release that a Tab change queued before the hold leaves the held keys for the box that opens', async () => {
  const box = document.createElement('input');
  document.body.append(box);
  window.addEventListener('keydown', route, true);
  releaseSoon();
  holdKeys();
  for (const key of 'demo') document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  await tick();
  box.focus();
  await tick();
  expect(box.value).toBe('demo');
});

test('the focus that goes back to the Prompt box of the old Session keeps the held keys for the box of the new one', async () => {
  const [old, next] = [document.createElement('input'), document.createElement('input')];
  old.setAttribute('aria-label', 'Prompt');
  next.setAttribute('aria-label', 'Prompt');
  document.body.append(old);
  window.addEventListener('keydown', route, true);
  holdKeys();
  old.focus();
  for (const key of 'demo') old.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  await tick();
  old.replaceWith(next);
  next.focus();
  await tick();
  expect([old.value, next.value]).toEqual(['', 'demo']);
});

test('the held keys go into the box of the new Tab before a key that goes to another Tab runs', async () => {
  const [next, other] = [document.createElement('input'), document.createElement('input')];
  document.body.append(next, other);
  window.addEventListener('keydown', route, true);
  holdKeys();
  for (const key of 'demo') document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  next.focus();
  next.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true, bubbles: true, cancelable: true }));
  other.focus();
  await tick();
  expect([next.value, other.value]).toEqual(['demo', '']);
});
