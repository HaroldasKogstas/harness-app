import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { closeTopPopup } from '../popups.ts';
import { PhoneTitle } from './screen.tsx';
import { Sheet } from './Sheet.tsx';

const width = window.innerWidth;

function resizeTo(next: number): void {
  act(() => {
    window.innerWidth = next;
    window.dispatchEvent(new Event('resize'));
  });
}

afterEach(() => {
  cleanup();
  resizeTo(width);
});

test('Back closes the open sheet first, also when a page with its own way back came behind the sheet after it opened', () => {
  resizeTo(360);
  const closed = vi.fn();
  const back = vi.fn();
  const view = (tabs: boolean, page: boolean) => (
    <>
      {page && <PhoneTitle title="lexer.ts" back={back} />}
      {tabs && (
        <Sheet label="Tabs" onClose={closed}>
          <p>Fix the build</p>
        </Sheet>
      )}
    </>
  );
  const { rerender } = render(view(true, false));
  rerender(view(true, true));

  expect(closeTopPopup()).toBe(true);
  expect([closed.mock.calls.length, back.mock.calls.length]).toEqual([1, 0]);

  rerender(view(false, true));
  expect(closeTopPopup()).toBe(true);
  expect([closed.mock.calls.length, back.mock.calls.length]).toEqual([1, 1]);
});
