import { afterEach, expect, test } from 'vitest';
import { giveKeys, heldKey, holdKeys, releaseKeys, releaseSoon, takeForTerminal } from './typeAhead.ts';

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

test.each(['Prompt', 'Prompt for desk-pc'])('the focus that goes back to the box "%s" of the old Session keeps the held keys for the box of the new one', async (label) => {
  const [old, next] = [document.createElement('input'), document.createElement('input')];
  old.setAttribute('aria-label', label);
  next.setAttribute('aria-label', label);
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

test('a hold takes the keyboard out of a frame, and gives it back with the keys when nothing opens', async () => {
  const frame = document.createElement('iframe');
  document.body.append(frame);
  frame.focus();
  const keys: string[] = [];
  frame.addEventListener('keydown', (event) => void keys.push(event.key));
  window.addEventListener('keydown', route, true);
  holdKeys(10);
  expect(document.activeElement).toBe(document.body);
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true, cancelable: true }));
  giveKeys('ab');
  expect(keys).toEqual([]);
  await expect.poll(() => keys.join('')).toBe('abd');
  expect(document.activeElement).toBe(frame);
});

test('a command that you type while a Terminal opens goes to the Terminal with its Enter, and without a Terminal it stays as text and sends nothing', async () => {
  const box = document.createElement('input');
  box.setAttribute('aria-label', 'Prompt');
  document.body.append(box);
  box.focus();
  const seen: string[] = [];
  box.addEventListener('keydown', (event) => void seen.push(event.key));
  window.addEventListener('keydown', route, true);
  const type = (keys: string[]): void => keys.forEach((key) => box.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
  holdKeys(undefined, true);
  type(['l', 'x', 'Backspace', 's', 'Enter']);
  expect(takeForTerminal()).toBe('lx\x7fs\r');
  expect([box.value, seen]).toEqual(['', []]);
  holdKeys(20, true);
  type(['l', 's', 'Enter']);
  await expect.poll(() => box.value).toBe('ls');
  expect(seen).toEqual(['l', 's']);
  holdKeys();
  type(['a']);
  expect(takeForTerminal()).toBe('');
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
