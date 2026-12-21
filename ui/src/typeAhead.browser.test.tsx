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
