import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { PanelZooms } from '@harness/protocol/settings';
import { usePanelZooms, useZoomBadge } from './zoom.tsx';

beforeEach(() => vi.useFakeTimers());

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

test('the zoom badge shows the percent at once, stays 1.2 s after the last step, then fades and goes, and it takes no focus and no clicks', () => {
  let show: (percent: number, place: Element | null) => void = () => {};
  function Host() {
    const [badge, shown] = useZoomBadge();
    show = shown;
    return (
      <div data-testid="tab-strip">
        <button type="button">Under</button>
        {badge}
      </div>
    );
  }
  render(<Host />);
  screen.getByRole('button').focus();

  act(() => show(110, null));
  const badge = screen.getByRole('status', { name: 'Zoom' });
  expect(badge.textContent).toBe('110%');
  expect(badge.className).toContain('pointer-events-none');
  expect(badge.className).not.toContain('opacity-0');
  expect(document.activeElement).toBe(screen.getByRole('button'));

  act(() => vi.advanceTimersByTime(1000));
  act(() => show(125, null));
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.getByRole('status', { name: 'Zoom' }).textContent).toBe('125%');
  expect(screen.getByRole('status', { name: 'Zoom' }).className).not.toContain('opacity-0');

  act(() => vi.advanceTimersByTime(200));
  expect(screen.getByRole('status', { name: 'Zoom' }).className).toContain('opacity-0');
  act(() => vi.advanceTimersByTime(300));
  expect(screen.queryByRole('status', { name: 'Zoom' })).toBeNull();
});

test('the panel zooms change at once, and a burst writes once, after the last change', () => {
  const save = vi.fn();
  let change: (zooms: PanelZooms) => void = () => {};
  function Host({ saved }: { saved: PanelZooms }) {
    const [zooms, changed] = usePanelZooms(saved, save);
    change = changed;
    return <output>{JSON.stringify(zooms)}</output>;
  }
  const { rerender } = render(<Host saved={{}} />);

  act(() => change({ sidebar: 110 }));
  act(() => vi.advanceTimersByTime(300));
  act(() => change({ sidebar: 125 }));
  expect(screen.getByRole('status').textContent).toBe('{"sidebar":125}');
  act(() => vi.advanceTimersByTime(300));
  expect(save).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(100));
  expect(save.mock.calls).toEqual([[{ sidebar: 125 }]]);

  rerender(<Host saved={{ sidebar: 125 }} />);
  rerender(<Host saved={{ rail: 90 }} />);
  expect(screen.getByRole('status').textContent).toBe('{"rail":90}');
});
