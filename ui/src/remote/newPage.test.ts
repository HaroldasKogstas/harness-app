import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { frameHeld, frameInput, loadWhenQuiet } from './newPage.ts';

let visible = true;

beforeEach(() => {
  vi.useFakeTimers();
  visible = true;
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => (visible ? 'visible' : 'hidden'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const touch = (): void => void window.dispatchEvent(new Event('pointerdown'));

const show = (on: boolean): void => {
  visible = on;
  document.dispatchEvent(new Event('visibilitychange'));
};

function start(busy = () => false) {
  const load = vi.fn();
  loadWhenQuiet(busy, load);
  return load;
}

test('a page that shows loads the new build only after 3 s with no touch and with no command on its way, and only one time', () => {
  let busy = true;
  const load = start(() => busy);
  loadWhenQuiet(() => false, load);
  vi.advanceTimersByTime(20_000);
  expect(load).not.toHaveBeenCalled();
  busy = false;
  touch();
  vi.advanceTimersByTime(2_400);
  touch();
  vi.advanceTimersByTime(2_900);
  expect(load).not.toHaveBeenCalled();
  vi.advanceTimersByTime(700);
  expect(load).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(60_000);
  expect(load).toHaveBeenCalledTimes(1);
});

test('a page waits while you type in a Tab of another PC, and while a menu is open there', () => {
  const load = start();
  for (let second = 0; second < 10; second++) {
    vi.advanceTimersByTime(1_000);
    window.dispatchEvent(new Event(second < 5 ? frameInput : frameHeld));
  }
  vi.advanceTimersByTime(2_900);
  expect(load).not.toHaveBeenCalled();
  vi.advanceTimersByTime(700);
  expect(load).toHaveBeenCalledTimes(1);
});

test('a page in the background loads the new build at once, and a page that comes back waits again', () => {
  const load = start();
  vi.advanceTimersByTime(1_000);
  show(false);
  expect(load).toHaveBeenCalledTimes(1);
  const late = start(() => !visible);
  show(false);
  vi.advanceTimersByTime(9_000);
  show(true);
  vi.advanceTimersByTime(2_900);
  expect(late).not.toHaveBeenCalled();
  vi.advanceTimersByTime(700);
  expect(late).toHaveBeenCalledTimes(1);
});

test('an open keyboard holds the new build back until 3 s after it closes, for ten minutes at the most', () => {
  document.documentElement.setAttribute('data-keyboard', '');
  const first = start();
  vi.advanceTimersByTime(20_000);
  document.documentElement.removeAttribute('data-keyboard');
  vi.advanceTimersByTime(2_900);
  expect(first).not.toHaveBeenCalled();
  vi.advanceTimersByTime(700);
  expect(first).toHaveBeenCalledTimes(1);
  document.documentElement.setAttribute('data-keyboard', '');
  const load = start();
  vi.advanceTimersByTime(599_000);
  expect(load).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1_500);
  document.documentElement.removeAttribute('data-keyboard');
  expect(load).toHaveBeenCalledTimes(1);
});

test('an open field for a new name holds the new build back, so the half-written name stays', () => {
  const field = document.createElement('input');
  field.setAttribute('data-holds-load', '');
  document.body.append(field);
  const load = start();
  vi.advanceTimersByTime(20_000);
  expect(load).not.toHaveBeenCalled();
  field.remove();
  vi.advanceTimersByTime(3_600);
  expect(load).toHaveBeenCalledTimes(1);
});
