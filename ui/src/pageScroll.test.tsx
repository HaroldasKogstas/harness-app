import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { PagePart } from './keys.tsx';
import { forgetPageScroll } from './pageScroll.ts';

afterEach(cleanup);

const body = (): HTMLElement => document.querySelector('[data-body]') as HTMLElement;

function scrollTo(top: number): void {
  body().scrollTop = top;
  body().dispatchEvent(new Event('scroll'));
}

function show(place: string, loaded = true, Part = PagePart) {
  const page = (ready: boolean) => (
    <Part place={place}>
      <h1>Page</h1>
      {ready && <div data-body="">Rows</div>}
    </Part>
  );
  const view = render(page(loaded));
  return { load: () => view.rerender(page(true)), leave: () => view.unmount() };
}

test('a page comes back to its scroll place, also when its rows arrive later', async () => {
  const first = show('tab-1/stats.main');
  scrollTo(320);
  first.leave();
  const other = show('tab-2/stats.main');
  expect(body().scrollTop).toBe(0);
  other.leave();
  const late = show('tab-1/stats.main', false);
  await act(async () => late.load());
  expect(body().scrollTop).toBe(320);
  late.leave();
});

test('a page that opens fresh starts at its top, and a key of the user stops the return', async () => {
  const first = show('tab-1/storage.main');
  scrollTo(200);
  first.leave();
  forgetPageScroll('tab-1/storage.main');
  const fresh = show('tab-1/storage.main');
  expect(body().scrollTop).toBe(0);
  scrollTo(150);
  fresh.leave();
  const late = show('tab-1/storage.main', false);
  document.querySelector('[data-testid="page"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
  await act(async () => late.load());
  expect(body().scrollTop).toBe(0);
  late.leave();
});

test('a page keeps its scroll place when the window loads again, such as at an update', async () => {
  vi.useFakeTimers();
  show('tab-1/settings');
  scrollTo(240);
  vi.advanceTimersByTime(1000);
  vi.useRealTimers();
  document.body.innerHTML = '';
  vi.resetModules();
  const again = await import('./keys.tsx');
  const late = show('tab-1/settings', false, again.PagePart);
  await act(async () => late.load());
  expect(body().scrollTop).toBe(240);
  late.leave();
});
