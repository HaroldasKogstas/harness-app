import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { HoverText, hoverDelay, hoverPlace } from './HoverText.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Live() {
  const [use, setUse] = useState(1);
  return (
    <>
      <span data-testid="disk" data-hover={`Disk 0 (F:): ${use}%`}>
        Disk
      </span>
      <button type="button" onClick={() => setUse((now) => now + 1)}>
        Sample
      </button>
      <span data-testid="plain">Other</span>
      <HoverText />
    </>
  );
}

test('a live hover text stays shown while its numbers change, and its text changes in place', async () => {
  vi.useFakeTimers();
  render(<Live />);
  fireEvent.pointerOver(screen.getByTestId('disk'), { clientX: 20, clientY: 30 });
  expect(screen.queryByRole('tooltip')).toBeNull();
  act(() => void vi.advanceTimersByTime(hoverDelay));
  const card = screen.getByRole('tooltip');
  expect(card.textContent).toBe('Disk 0 (F:): 1%');

  act(() => screen.getByRole('button', { name: 'Sample' }).click());
  await act(async () => {});
  expect(screen.getByRole('tooltip')).toBe(card);
  expect(card.textContent).toBe('Disk 0 (F:): 2%');

  fireEvent.pointerOver(screen.getByTestId('plain'));
  expect(screen.queryByRole('tooltip')).toBeNull();
});

const wait = (ms: number): void => act(() => void vi.advanceTimersByTime(ms));

test('a title shows in the card and never in the hover text of the browser too, it comes back after the pointer leaves, and a title that goes away during the hover stays away', async () => {
  vi.useFakeTimers();
  const Send = ({ off }: { off: boolean }) => (
    <>
      <button type="button" title={off ? 'Write a Prompt first' : undefined} aria-label="Send" />
      <p>Text</p>
      <HoverText />
    </>
  );
  const view = render(<Send off />);
  const button = screen.getByRole('button', { name: 'Send' });
  fireEvent.pointerOver(button);
  expect(button.getAttribute('title')).toBe('');
  wait(hoverDelay);
  expect(screen.getByRole('tooltip').textContent).toBe('Write a Prompt first');
  fireEvent.pointerOver(screen.getByText('Text'));
  expect(button.getAttribute('title')).toBe('Write a Prompt first');

  fireEvent.pointerOver(button);
  view.rerender(<Send off={false} />);
  await act(async () => {});
  wait(hoverDelay);
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.pointerOver(screen.getByText('Text'));
  expect(button.hasAttribute('title')).toBe(false);
});

test('while one card shows, the card of the next button shows at once, a press closes it until the pointer leaves, and a text that only repeats its label does not show', () => {
  vi.useFakeTimers();
  render(
    <>
      <button type="button" title="Mute" aria-label="Mute" />
      <button type="button" title="Settings (Ctrl+,)" aria-label="Settings" />
      <button type="button" title="Close">
        Close
      </button>
      <div data-testid="row" title={'Fix the build\nCLI · build-54'}>
        <span>Fix the build</span>
        <span>build-54</span>
        <span>CLI</span>
      </div>
      <HoverText />
    </>,
  );
  fireEvent.pointerOver(screen.getByRole('button', { name: 'Mute' }));
  wait(hoverDelay - 1);
  expect(screen.queryByRole('tooltip')).toBeNull();
  wait(1);
  expect(screen.getByRole('tooltip').textContent).toBe('Mute');
  fireEvent.pointerOver(screen.getByRole('button', { name: 'Settings' }));
  wait(0);
  expect(screen.getByRole('tooltip').textContent).toBe('Settings (Ctrl+,)');
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Settings' }));
  wait(hoverDelay * 2);
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.pointerOver(screen.getByRole('button', { name: 'Close' }));
  wait(hoverDelay * 2);
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.pointerOver(screen.getByTestId('row'));
  wait(hoverDelay * 2);
  expect(screen.queryByRole('tooltip')).toBeNull();
});

test('the card is centered under a small button, starts at the left edge of a Tab, follows the pointer on a wide row, and stays inside the window', () => {
  const view = { width: 1000, height: 600 };
  const card = { width: 200, height: 24 };
  const box = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height });
  expect(hoverPlace({ box: box(500, 10, 30, 30), x: 505, y: 20 }, card, view)).toEqual({ left: 415, top: 46 });
  expect(hoverPlace({ box: box(300, 6, 140, 38), x: 400, y: 20 }, card, view)).toEqual({ left: 300, top: 50 });
  expect(hoverPlace({ box: box(10, 100, 400, 30), x: 200, y: 110 }, card, view)).toEqual({ left: 200, top: 136 });
  expect(hoverPlace({ box: box(960, 570, 28, 28), x: 970, y: 580 }, card, view)).toEqual({ left: 796, top: 540 });
  expect(hoverPlace({ box: null, x: 950, y: 590 }, card, view)).toEqual({ left: 796, top: 558 });
});
