import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { usePopup } from '../popups.ts';
import type { FrameLink } from '../remote/frameLink.ts';
import { useBackTrap } from './back.ts';
import { frameDepth, hostTakesBack, onPopFrame } from './frameBar.ts';

const link = vi.hoisted(() => ({ now: null as Pick<FrameLink, 'depth' | 'onPop'> | null }));

vi.mock('../remote/frameLink.ts', () => ({
  get frameLink() {
    return link.now;
  },
}));

const push = vi.spyOn(window.history, 'pushState').mockImplementation(() => {});

function Trap({ depth, close }: { depth: number; close(): void }) {
  useBackTrap(true, depth, close);
  return null;
}

function Menu() {
  usePopup(() => {});
  return null;
}

const pressBack = (): void => act(() => void window.dispatchEvent(new PopStateEvent('popstate')));

beforeEach(() => push.mockClear());

afterEach(() => {
  cleanup();
  link.now = null;
  act(() => {
    frameDepth.set(0);
    hostTakesBack.set(null);
  });
});

test('Back closes the top step in the frame of another PC, and a menu of the window itself closes first', () => {
  const close = vi.fn();
  const popped = vi.fn();
  const off = onPopFrame(popped);
  const view = render(<Trap depth={1} close={close} />);
  act(() => frameDepth.set(2));
  pressBack();
  expect([popped.mock.calls.length, close.mock.calls.length]).toEqual([1, 0]);
  view.rerender(
    <>
      <Trap depth={2} close={close} />
      <Menu />
    </>,
  );
  pressBack();
  expect([popped.mock.calls.length, close.mock.calls.length]).toEqual([1, 1]);
  act(() => frameDepth.set(0));
  view.rerender(<Trap depth={1} close={close} />);
  pressBack();
  expect([popped.mock.calls.length, close.mock.calls.length]).toEqual([1, 2]);
  off();
});

test('a frame keeps no history entry of its own: it tells the window how many steps Back has, and an older window leaves Back to the frame', () => {
  const depth = vi.fn();
  link.now = { depth, onPop: () => () => {} };
  const view = render(<Trap depth={2} close={() => {}} />);
  expect(push).not.toHaveBeenCalled();
  act(() => hostTakesBack.set(true));
  view.rerender(<Trap depth={1} close={() => {}} />);
  expect(depth.mock.calls).toEqual([[2], [1]]);
  expect(push).not.toHaveBeenCalled();
  act(() => hostTakesBack.set(false));
  expect(push).toHaveBeenCalledTimes(1);
});
