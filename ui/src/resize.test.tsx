import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { railFit, railLimits, railLimitsOf, ResizeEdge, sidebarFits, sidebarLimits, sidebarRoom } from './resize.tsx';

afterEach(cleanup);

function edge(size = 300) {
  const onDrag = vi.fn();
  const onSize = vi.fn();
  render(<ResizeEdge label="Sidebar width" side="right" size={size} limits={sidebarLimits} room={() => 50} onDrag={onDrag} onSize={onSize} />);
  return { onDrag, onSize, element: screen.getByRole('separator', { name: 'Sidebar width' }) };
}

test('the focused edge takes Left and Right in steps of 10 px within its limits, and fast steps add up before the new size comes back', () => {
  const { onSize, element } = edge();
  expect(element.tabIndex).toBe(0);
  expect(element.getAttribute('aria-valuenow')).toBe('300');
  fireEvent.keyDown(element, { key: 'ArrowRight' });
  fireEvent.keyDown(element, { key: 'ArrowRight' });
  fireEvent.keyDown(element, { key: 'ArrowLeft' });
  expect(onSize.mock.calls).toEqual([[310], [320], [310]]);
  cleanup();
  const wide = edge(345);
  for (let press = 0; press < 6; press++) fireEvent.keyDown(wide.element, { key: 'ArrowRight' });
  expect(wide.onSize.mock.calls).toEqual([[355], [365], [375], [385], [395], [395]]);
});

test('a drag captures the pointer, shows the active line, and ends with the last size on a pointer cancel or a window blur', () => {
  const { onDrag, onSize, element } = edge();
  const capture = vi.fn();
  element.setPointerCapture = capture;
  fireEvent.pointerDown(element, { button: 0, clientX: 100, pointerId: 7 });
  expect(capture).toHaveBeenCalledWith(7);
  expect(element.dataset.dragging).toBe('');
  window.dispatchEvent(new MouseEvent('pointermove', { clientX: 130 }));
  expect(onDrag).toHaveBeenLastCalledWith(330);
  window.dispatchEvent(new Event('pointercancel'));
  expect(onDrag).toHaveBeenLastCalledWith(null);
  expect(onSize).toHaveBeenCalledWith(330);
  expect(element.dataset.dragging).toBeUndefined();
  window.dispatchEvent(new MouseEvent('pointermove', { clientX: 200 }));
  expect(onDrag).toHaveBeenLastCalledWith(null);
  fireEvent.pointerDown(element, { button: 0, clientX: 100, pointerId: 8 });
  window.dispatchEvent(new MouseEvent('pointermove', { clientX: 90 }));
  window.dispatchEvent(new Event('blur'));
  expect(onSize).toHaveBeenLastCalledWith(290);
});

test('in a narrowing window the rail gives way first: it narrows, its columns stack, and it leaves its place; then the Sidebar narrows and leaves its place; the Tab groups keep their least width', () => {
  const least = 730;
  const plan = (window: number) => {
    const fits = sidebarFits(window, least);
    const sidebar = fits ? Math.min(600, sidebarRoom(window, least)) : 0;
    const main = window - 16 - (fits ? sidebar + 10 : 0);
    const space = main - 10 - least;
    const rail = space >= railLimits.min ? railFit(2, 681, space).width : 0;
    return { sidebar, rail, stacked: rail > 0 && rail < railLimitsOf(2).min, groups: main - (rail > 0 ? rail + 10 : 0) };
  };
  expect(plan(2400)).toEqual({ sidebar: 600, rail: 681, stacked: false, groups: 1083 });
  expect(plan(1700)).toEqual({ sidebar: 600, rail: 334, stacked: false, groups: 730 });
  expect(plan(1650)).toEqual({ sidebar: 600, rail: 284, stacked: true, groups: 730 });
  expect(plan(1580)).toEqual({ sidebar: 600, rail: 0, stacked: false, groups: 954 });
  expect(plan(1300)).toEqual({ sidebar: 544, rail: 0, stacked: false, groups: 730 });
  expect(plan(966)).toEqual({ sidebar: 210, rail: 0, stacked: false, groups: 730 });
  expect(plan(950)).toEqual({ sidebar: 0, rail: 0, stacked: false, groups: 934 });
  for (let window = 900; window <= 2400; window += 10) {
    const { sidebar, rail, groups } = plan(window);
    if (sidebar < 600) expect(rail).toBe(0);
    if (rail > 0) expect(rail).toBeGreaterThanOrEqual(railLimits.min);
    if (sidebar > 0) expect(sidebar).toBeGreaterThanOrEqual(sidebarLimits.min);
    expect(groups).toBeGreaterThanOrEqual(Math.min(least, window - 16));
  }
});

test('a rail with no width of the user gives up its width before the chat goes under 640 px, down to 160 px for each column, and a width of the user stays', () => {
  const chatOf = (area: number, kept: number | null): [number, number] => {
    const { width } = railFit(2, kept, area - 370);
    return [width, area - 10 - width];
  };
  expect(chatOf(1600, null)).toEqual([618, 972]);
  expect(chatOf(1200, null)).toEqual([550, 640]);
  expect(chatOf(990, null)).toEqual([340, 640]);
  expect(chatOf(900, null)).toEqual([330, 560]);
  expect(chatOf(1200, 618)).toEqual([618, 572]);
});
