import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { BusyButton, Wait, waitDelayMs } from './Wait.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

test('a wait is a status that shows the spinner and its text only after its delay, so a fast load shows nothing', () => {
  vi.useFakeTimers();
  render(<Wait text="Reading the folders…" />);
  const status = screen.getByRole('status');
  expect(status.textContent).toBe('');
  expect(screen.queryByTestId('spinner')).toBeNull();
  act(() => vi.advanceTimersByTime(waitDelayMs - 1));
  expect(status.textContent).toBe('');
  act(() => vi.advanceTimersByTime(1));
  expect(status.textContent).toBe('Reading the folders…');
  expect(status.querySelector('[data-testid="spinner"]')).not.toBeNull();
});

test('a wait with its own delay waits that long, and a delay of 0 shows at once', () => {
  vi.useFakeTimers();
  render(
    <>
      <Wait text="Late" delay={1000} />
      <Wait text="Now" delay={0} />
    </>,
  );
  expect(screen.getByText('Now')).toBeTruthy();
  act(() => vi.advanceTimersByTime(999));
  expect(screen.queryByText('Late')).toBeNull();
  act(() => vi.advanceTimersByTime(1));
  expect(screen.getByText('Late')).toBeTruthy();
});

test('a wait that ends before its delay never shows', () => {
  vi.useFakeTimers();
  const { unmount } = render(<Wait text="Reading" />);
  act(() => vi.advanceTimersByTime(100));
  unmount();
  act(() => vi.advanceTimersByTime(waitDelayMs));
  expect(screen.queryByText('Reading')).toBeNull();
});

test('a busy button shows the spinner and its busy text and is off', () => {
  const click = vi.fn();
  const { rerender } = render(
    <BusyButton busyText="Applying…" onClick={click} className="btn">
      Apply
    </BusyButton>,
  );
  const button = screen.getByRole('button');
  expect(button.textContent).toBe('Apply');
  expect((button as HTMLButtonElement).disabled).toBe(false);
  rerender(
    <BusyButton busy busyText="Applying…" onClick={click} className="btn">
      Apply
    </BusyButton>,
  );
  expect(button.textContent).toBe('Applying…');
  expect((button as HTMLButtonElement).disabled).toBe(true);
  expect(button.getAttribute('aria-busy')).toBe('true');
  expect(button.querySelector('[data-testid="spinner"]')).not.toBeNull();
  expect(button.className).toBe('btn');
});

test('a busy button whose click gives a promise is busy until the promise ends, also when it fails', async () => {
  let finish: () => void = () => {};
  let fail: (error: Error) => void = () => {};
  const { rerender } = render(<BusyButton onClick={() => new Promise<void>((resolve) => (finish = resolve))}>Refresh</BusyButton>);
  const button = screen.getByRole('button') as HTMLButtonElement;
  fireEvent.click(button);
  expect(button.disabled).toBe(true);
  expect(button.textContent).toBe('Refresh');
  expect(button.querySelector('[data-testid="spinner"]')).not.toBeNull();
  await act(async () => finish());
  expect(button.disabled).toBe(false);
  expect(button.querySelector('[data-testid="spinner"]')).toBeNull();
  rerender(<BusyButton onClick={() => new Promise<void>((_resolve, reject) => (fail = reject))}>Refresh</BusyButton>);
  fireEvent.click(button);
  expect(button.disabled).toBe(true);
  await act(async () => fail(new Error('The engine server is not connected. Try again.')));
  expect(button.disabled).toBe(false);
  expect(screen.getByRole('alert').textContent).toBe('The engine server is not connected. Try again.');
  rerender(<BusyButton onClick={() => new Promise<void>(() => {})}>Refresh</BusyButton>);
  fireEvent.click(button);
  expect(screen.queryByRole('alert')).toBeNull();
});

test('a busy button with no promise and no busy state stays on, and an off button stays off', () => {
  const click = vi.fn(() => undefined);
  const { rerender } = render(<BusyButton onClick={click}>Copy</BusyButton>);
  fireEvent.click(screen.getByRole('button'));
  expect(click).toHaveBeenCalledTimes(1);
  expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(false);
  rerender(
    <BusyButton disabled onClick={click}>
      Copy
    </BusyButton>,
  );
  expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByRole('button').getAttribute('aria-busy')).toBeNull();
});
