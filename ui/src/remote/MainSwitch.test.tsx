import { act, cleanup, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { setFrameClear } from './framePlace.tsx';
import { MainSwitch } from './MainSwitch.tsx';

beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));

afterEach(() => {
  cleanup();
  for (const frame of ['f1', 'f2']) setFrameClear(frame, false);
  vi.useRealTimers();
});

const mounts: string[] = [];

function Chat({ name }: { name: string }) {
  useEffect(() => {
    mounts.push(name);
  }, []);
  return <p>{name}</p>;
}

const view = (frame: string | null, name: string) => (
  <MainSwitch frame={frame}>
    <Chat name={name} />
  </MainSwitch>
);

const hidden = (text: string): boolean => screen.getByText(text).closest('.opacity-0') !== null;

test('the old view stays until the frame shows its Session, and both keep their state', () => {
  mounts.length = 0;
  const { rerender } = render(view(null, 'Fix the build'));
  rerender(view('f1', 'Add a test'));
  expect(screen.getByTestId('held-view').textContent).toBe('Fix the build');
  expect(hidden('Add a test')).toBe(true);
  act(() => setFrameClear('f1', true));
  expect(screen.queryByTestId('held-view')).toBeNull();
  expect(hidden('Add a test')).toBe(false);
  expect(mounts).toEqual(['Fix the build', 'Add a test']);
  rerender(view(null, 'Fix the build'));
  expect(screen.queryByText('Add a test')).toBeNull();
  expect(hidden('Fix the build')).toBe(false);
});

test('on the phone, the old view goes away at once, because the title of the new one stands over it', () => {
  const width = window.innerWidth;
  window.innerWidth = 412;
  onTestFinished(() => void (window.innerWidth = width));
  const { rerender } = render(view(null, 'Fix the build'));
  rerender(view('f1', 'Add a test'));
  expect(screen.queryByText('Fix the build')).toBeNull();
  expect(hidden('Add a test')).toBe(false);
});

test('a frame that takes longer than a moment shows its stand-in until the Session is there', () => {
  const own = (
    <MainSwitch frame={null}>
      <Chat name="Fix the build" />
    </MainSwitch>
  );
  const { rerender } = render(own);
  rerender(
    <MainSwitch frame="f1" standIn={() => <p>stand-in</p>}>
      <Chat name="Add a test" />
    </MainSwitch>,
  );
  expect(screen.queryByText('stand-in')).toBeNull();
  act(() => void vi.advanceTimersByTime(400));
  expect(screen.getByText('stand-in')).toBeTruthy();
  act(() => setFrameClear('f1', true));
  expect(screen.queryByText('stand-in')).toBeNull();
  rerender(own);
  expect(screen.queryByText('stand-in')).toBeNull();
});

test('a frame that takes long does not hold the old view for longer than a moment, also after a second switch', () => {
  const { rerender } = render(view(null, 'Fix the build'));
  rerender(view('f1', 'Add a test'));
  act(() => void vi.advanceTimersByTime(400));
  expect(screen.queryByTestId('held-view')).toBeNull();
  expect(hidden('Add a test')).toBe(false);
  rerender(view('f2', 'Write the docs'));
  expect(screen.getByTestId('held-view').textContent).toBe('Add a test');
  act(() => void vi.advanceTimersByTime(400));
  expect(hidden('Write the docs')).toBe(false);
});
