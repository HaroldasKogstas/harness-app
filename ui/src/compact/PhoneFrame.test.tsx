import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import type { Pending } from './nav.ts';
import { PhoneWait } from './PhoneFrame.tsx';
import { createPhoneScreen, PhoneScreenPart, ScreenWait } from './screen.tsx';

afterEach(cleanup);

test('the frame of a chat that opens stays the same from the tap until the chat is there, and a chat that the window has already takes its place at once', () => {
  const place = createPhoneScreen();
  const view = (pending: Pending | null, waits: boolean) => (
    <PhoneScreenPart screen={place}>
      {waits && <ScreenWait />}
      <PhoneWait screen={place} pending={pending} status />
    </PhoneScreenPart>
  );
  const tapped: Pending = { title: 'Fix the build', sub: 'demo', to: 's1', nav: false };
  const { rerender } = render(view(tapped, false));
  const frame = screen.getByTestId('phone-wait');

  rerender(view(null, true));
  expect(screen.getByTestId('phone-wait')).toBe(frame);

  rerender(view(null, false));
  expect(screen.queryByTestId('phone-wait')).toBeNull();

  rerender(view(tapped, false));
  rerender(view(null, false));
  expect(screen.queryByTestId('phone-wait')).toBeNull();
});

test('a wait with a limit ends at its limit, and the other waits of the screen go on', () => {
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());
  const place = createPhoneScreen();
  const view = (facts: boolean) => (
    <PhoneScreenPart screen={place}>
      <ScreenWait />
      {facts && <ScreenWait most={500} />}
    </PhoneScreenPart>
  );
  const { rerender } = render(view(true));
  expect(place.get().waits).toBe(2);
  act(() => void vi.advanceTimersByTime(500));
  expect(place.get().waits).toBe(1);
  rerender(view(false));
  expect(place.get().waits).toBe(1);
});
