import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import type { ScrollBars } from '@harness/protocol/scroll-bars';
import './index.css';
import { BarChoicesContext, BarMenu } from './scrollBars.tsx';
import { Window } from './Window.tsx';

afterEach(cleanup);

const none = 'rgba(0, 0, 0, 0)';

const long = <div style={{ height: 4000, flex: 'none' }} />;

const show = (bars: ScrollBars, setBars = vi.fn()) => {
  render(
    <BarChoicesContext value={{ bars, rail: null, setBars, setRail: () => {} }}>
      <Window sidebar={long}>
        <p data-testid="away">Away</p>
      </Window>
      <BarMenu />
    </BarChoicesContext>,
  );
  return setBars;
};

const list = (): { room: number; thumb: string; color: string } => {
  const box = screen.getByTestId('sidebar-modules');
  const style = getComputedStyle(box);
  return { room: box.offsetWidth - box.clientWidth, thumb: style.getPropertyValue('--thumb'), color: style.scrollbarColor };
};

test('the bar of the Sidebar takes no room by default, always the same room with the other choices, and shows with the pointer in the list or at all times', async () => {
  await page.viewport(1280, 800);
  show({});
  expect(list().room).toBe(0);
  cleanup();

  show({ sidebar: 'hover' });
  await userEvent.hover(screen.getByTestId('away'));
  await vi.waitFor(() => expect(list()).toEqual({ room: 10, thumb: none, color: 'auto' }));
  await userEvent.hover(screen.getByTestId('sidebar-modules'));
  await vi.waitFor(() => expect(list().thumb).not.toBe(none));
  cleanup();

  show({ sidebar: 'shown' });
  await userEvent.hover(screen.getByTestId('away'));
  await vi.waitFor(() => expect(list().thumb).not.toBe(none));
  expect(list().room).toBe(10);
});

test('a right-click on the bar or on the free space of a section opens its choices, and a pick stores the choice', async () => {
  await page.viewport(1280, 800);
  const setBars = show({ sidebar: 'shown' });
  const box = screen.getByTestId('sidebar-modules');
  const { right, top } = box.getBoundingClientRect();
  fireEvent.contextMenu(box, { clientX: right - 4, clientY: top + 40 });
  const items = [...screen.getByRole('menu', { name: 'Scroll bar' }).querySelectorAll('[role="menuitemcheckbox"]')];
  expect(items.map((item) => [item.textContent, item.getAttribute('aria-checked')])).toEqual([
    ['Shown✓', 'true'],
    ['While you use it', 'false'],
    ['Hidden', 'false'],
  ]);
  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Hidden' }));
  expect(setBars).toHaveBeenCalledWith({});
});

test('the phone shows no scroll bar, so a long press on a free place opens no choices for it', async () => {
  await page.viewport(360, 800);
  render(
    <>
      <div data-section="chat" data-testid="free" style={{ height: 200 }} />
      <BarMenu />
    </>,
  );
  fireEvent.contextMenu(screen.getByTestId('free'));
  expect(screen.queryByRole('menu')).toBeNull();
});
