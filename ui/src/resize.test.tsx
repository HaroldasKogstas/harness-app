import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { minSize, type SplitNode } from '@harness/protocol/tab-groups';
import { groupRailWidth } from './TabGroups.tsx';
import { heldOf, paneLimitsIn, railFit, railLimits, ResizeEdge, restOf, sidebarFit, sidebarFits, sidebarLimits, sidebarRoom, sizeIn, type SizeSet } from './resize.tsx';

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
  fireEvent.pointerMove(window, { clientX: 130, pointerId: 7 });
  expect(onDrag).toHaveBeenLastCalledWith(330);
  fireEvent.pointerCancel(window, { pointerId: 7 });
  expect(onDrag).toHaveBeenLastCalledWith(null);
  expect(onSize).toHaveBeenCalledWith(330);
  expect(element.dataset.dragging).toBeUndefined();
  fireEvent.pointerMove(window, { clientX: 200, pointerId: 7 });
  expect(onDrag).toHaveBeenLastCalledWith(null);
  fireEvent.pointerDown(element, { button: 0, clientX: 100, pointerId: 8 });
  fireEvent.pointerMove(window, { clientX: 90, pointerId: 8 });
  window.dispatchEvent(new Event('blur'));
  expect(onSize).toHaveBeenLastCalledWith(290);
});

test('a drag that ended stays ended when the window loses the focus later, a second finger does not move the edge, and a press with no move keeps the size', () => {
  const { onDrag, onSize, element } = edge();
  fireEvent.pointerDown(element, { button: 0, clientX: 100, pointerId: 7 });
  fireEvent.pointerMove(window, { clientX: 130, pointerId: 7 });
  fireEvent.pointerMove(window, { clientX: 20, pointerId: 9 });
  fireEvent.pointerUp(window, { clientX: 20, pointerId: 9 });
  expect(onDrag).toHaveBeenLastCalledWith(330);
  fireEvent.pointerUp(window, { clientX: 130, pointerId: 7 });
  window.dispatchEvent(new Event('blur'));
  expect(onSize.mock.calls).toEqual([[330]]);
  expect(onDrag.mock.calls.filter(([size]) => size === null)).toHaveLength(1);
  fireEvent.pointerDown(element, { button: 0, clientX: 100, pointerId: 8 });
  fireEvent.pointerUp(window, { clientX: 100, pointerId: 8 });
  expect(onSize).toHaveBeenCalledTimes(1);
});

const chatOf = (area: number, kept: number | null, set?: SizeSet, held = 0): { rail: number; chat: number } => {
  const space = area - 370;
  const { width, room } = railFit(2, kept, space, restOf(280, kept, space, set), Infinity, heldOf(held, kept, space, set));
  return room ? { rail: width, chat: area - 10 - width } : { rail: 0, chat: area };
};

test('a rail of two columns gives way before the chat goes under 640 px: it narrows to the standard width of its columns, then to one column, and then it leaves its place, also with a width of the user', () => {
  expect(chatOf(1600, 693)).toEqual({ rail: 693, chat: 897 });
  expect(chatOf(1300, 693)).toEqual({ rail: 650, chat: 640 });
  expect(chatOf(1268, 693)).toEqual({ rail: 618, chat: 640 });
  expect(chatOf(1267, 693)).toEqual({ rail: 304, chat: 953 });
  expect(chatOf(1191, 693)).toEqual({ rail: 304, chat: 877 });
  expect(chatOf(1191, null)).toEqual({ rail: 304, chat: 877 });
  expect(chatOf(920, 693)).toEqual({ rail: 270, chat: 640 });
  expect(chatOf(889, 693)).toEqual({ rail: 0, chat: 889 });
  expect(chatOf(1191, 420)).toEqual({ rail: 420, chat: 761 });
  for (let area = 700; area <= 1900; area += 7) {
    const { rail, chat } = chatOf(area, 693);
    if (rail > 0) expect(chat).toBeGreaterThanOrEqual(640);
  }
});

test('a width that the user set in a window of this size stays and keeps the chat as he left it, and in a much smaller window the chat takes its 640 px back', () => {
  const set = { size: 693, space: 1191 - 370 };
  expect(chatOf(1191, 693, set)).toEqual({ rail: 693, chat: 488 });
  expect(chatOf(1400, 693, set)).toEqual({ rail: 693, chat: 697 });
  expect(chatOf(1150, 693, set)).toEqual({ rail: 652, chat: 488 });
  expect(chatOf(1060, 693, set)).toEqual({ rail: 304, chat: 746 });
  expect(chatOf(1191, 500, set)).toEqual({ rail: 500, chat: 681 });
});

test('a hidden Sidebar gives its room to the chat and not to a rail that is narrower than its width, a rail with no room comes at its standard width, and a width that the user set with no Sidebar stays', () => {
  expect(chatOf(1191, 693)).toEqual({ rail: 304, chat: 877 });
  expect(chatOf(1536, 693, undefined, 345)).toEqual({ rail: 304, chat: 1222 });
  expect(chatOf(1300 + 345, 693, undefined, 345)).toEqual({ rail: 650, chat: 985 });
  expect(chatOf(2000, 693, undefined, 345)).toEqual({ rail: 693, chat: 1297 });
  expect(chatOf(780, 693)).toEqual({ rail: 0, chat: 780 });
  expect(chatOf(780 + 345, 693, undefined, 345)).toEqual({ rail: 304, chat: 811 });
  expect(chatOf(1536, 693, { size: 693, space: 1536 - 370 }, 345)).toEqual({ rail: 693, chat: 833 });
});

test('a Sidebar that is wider than its standard width gives the extra width back while the main area has less than 640 px, and a width that the user set here stays', () => {
  const plan = (window: number, kept: number | null, set?: SizeSet): { sidebar: number; main: number } => {
    const space = sidebarRoom(window, 360);
    const sidebar = sidebarFit(kept, space, restOf(280, kept, space, set)).width;
    return { sidebar, main: window - 26 - sidebar };
  };
  expect(plan(1552, 335)).toEqual({ sidebar: 335, main: 1191 });
  expect(plan(1100, 600)).toEqual({ sidebar: 434, main: 640 });
  expect(plan(900, 600)).toEqual({ sidebar: 292, main: 582 });
  expect(plan(620, 600)).toEqual({ sidebar: 234, main: 360 });
  expect(plan(1100, 600, { size: 600, space: 714 })).toEqual({ sidebar: 600, main: 474 });
});

test('the Diff pane narrows to 420 px so that the chat keeps 640 px', () => {
  expect(sizeIn(paneLimitsIn(1191), null)).toBe(480);
  expect(sizeIn(paneLimitsIn(1191), 900)).toBe(541);
  expect(sizeIn(paneLimitsIn(881), 900)).toBe(420);
  expect(sizeIn(paneLimitsIn(881), 300)).toBe(300);
  expect(sizeIn(paneLimitsIn(null), 900)).toBe(900);
});

test('next to Tab groups that stand over each other the rail gives way as next to one Tab group, so each chat keeps 640 px', () => {
  vi.stubGlobal('innerWidth', 1552);
  const group = (id: string): SplitNode => ({ kind: 'group', id, tabs: [], active: '' }) as unknown as SplitNode;
  const layout = { kind: 'split', id: 's', dir: 'column', ratio: 0.5, first: group('a'), second: group('b') } as SplitNode;
  expect(groupRailWidth(layout, 1191, 2, null)).toBe(304);
  expect(groupRailWidth(layout, 1268, 2, null)).toBe(618);
  vi.unstubAllGlobals();
});

test('in a narrowing window with two Tab groups the rail leaves its place before a group goes under 480 px, then the Sidebar narrows and leaves its place, and the groups keep 360 px each', () => {
  const group = (id: string): SplitNode => ({ kind: 'group', id, tabs: [], active: '' }) as unknown as SplitNode;
  const layout = { kind: 'split', id: 's', dir: 'row', ratio: 0.5, first: group('a'), second: group('b') } as SplitNode;
  const least = minSize(layout, 'row');
  const wish = minSize(layout, 'row', 480);
  expect([least, wish]).toEqual([730, 970]);
  const plan = (window: number) => {
    const space = sidebarRoom(window, least);
    const sidebar = sidebarFits(window, least) ? sidebarFit(600, space, wish - least).width : 0;
    const main = window - 16 - (sidebar > 0 ? sidebar + 10 : 0);
    const { width, room } = railFit(2, 681, main - 10 - least, wish - least);
    return { sidebar, rail: room ? width : 0, groups: main - (room ? width + 10 : 0) };
  };
  expect(plan(2400)).toEqual({ sidebar: 600, rail: 681, groups: 1083 });
  expect(plan(2000)).toEqual({ sidebar: 600, rail: 304, groups: 1060 });
  expect(plan(1840)).toEqual({ sidebar: 600, rail: 0, groups: 1214 });
  expect(plan(1552)).toEqual({ sidebar: 556, rail: 0, groups: 970 });
  expect(plan(1100)).toEqual({ sidebar: 292, rail: 0, groups: 782 });
  expect(plan(966)).toEqual({ sidebar: 210, rail: 0, groups: 730 });
  expect(plan(950)).toEqual({ sidebar: 0, rail: 0, groups: 934 });
  for (let window = 900; window <= 2400; window += 10) {
    const { sidebar, rail, groups } = plan(window);
    if (rail > 0) expect(rail).toBeGreaterThanOrEqual(railLimits.min);
    if (rail > 0) expect(groups).toBeGreaterThanOrEqual(wish);
    if (sidebar > 0) expect(sidebar).toBeGreaterThanOrEqual(sidebarLimits.min);
    expect(groups).toBeGreaterThanOrEqual(Math.min(least, window - 16));
  }
});
