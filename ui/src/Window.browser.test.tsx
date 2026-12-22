import { useState, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import './index.css';
import { NewSessionPage } from './NewSessionPage.tsx';
import { Page, SessionLayout, Window } from './Window.tsx';
import { closeTopPopup } from './popups.ts';

afterEach(cleanup);

function box(testId: string): { x: number; y: number; width: number; height: number } {
  const { x, y, width, height } = screen.getByTestId(testId).getBoundingClientRect();
  return { x, y, width, height };
}

test.each([
  {
    size: [1280, 800],
    tabStrip: { x: 8, y: 0, width: 1264, height: 50 },
    sidebar: { x: 8, y: 58, width: 292, height: 628 },
    main: { x: 310, y: 58, width: 962, height: 628 },
    chat: { x: 310, y: 58, width: 648, height: 628 },
    rail: { x: 968, y: 58, width: 304, height: 628 },
    statusLine: { x: 8, y: 694, width: 1264, height: 98 },
  },
  {
    size: [1024, 640],
    tabStrip: { x: 8, y: 0, width: 1008, height: 50 },
    sidebar: { x: 8, y: 58, width: 292, height: 468 },
    main: { x: 310, y: 58, width: 706, height: 468 },
    chat: { x: 310, y: 58, width: 706, height: 468 },
    rail: null,
    statusLine: { x: 8, y: 534, width: 1008, height: 98 },
  },
])('lays out the regions of the Session view at $size.0 × $size.1', async ({ size: [width = 0, height = 0], ...regions }) => {
  await page.viewport(width, height);
  render(
    <Window>
      <SessionLayout chat={null} />
    </Window>,
  );

  expect(box('tab-strip')).toEqual(regions.tabStrip);
  expect(box('logo')).toEqual({ x: 12, y: 11, width: 28, height: 28 });
  expect(box('sidebar')).toEqual(regions.sidebar);
  expect(box('main-area')).toEqual(regions.main);
  expect(box('chat-column')).toEqual(regions.chat);
  if (regions.rail === null) expect(screen.queryByTestId('rail')).toBeNull();
  else expect(box('rail')).toEqual(regions.rail);
  expect(box('status-line')).toEqual(regions.statusLine);
});

test('the frame of a Session shows the status line, but not when it is as narrow as a phone', async () => {
  await page.viewport(1280, 800);
  render(
    <Window bare>
      <SessionLayout chat={null} />
    </Window>,
  );
  expect(screen.queryByTestId('status-line')).not.toBeNull();
  await page.viewport(412, 800);
  await vi.waitFor(() => expect(screen.queryByTestId('status-line')).toBeNull());
});

test('on the phone, a new name typed in a Session row keeps the Session list, and a search opens the view', async () => {
  await page.viewport(412, 800);
  render(
    <Window
      phone={{ viewKey: null, title: 'Harness' }}
      sidebar={
        <>
          <div role="option" aria-selected="false" data-session="s1">
            <input aria-label="Name" />
          </div>
          <input aria-label="Search" data-opens-view />
        </>
      }
    >
      <SessionLayout chat={null} />
    </Window>,
  );
  expect(screen.getByTestId('window').dataset['screen']).toBe('list');
  fireEvent.input(screen.getByLabelText('Name'), { target: { value: 'A' } });
  expect(screen.getByTestId('window').dataset['screen']).toBe('list');
  fireEvent.input(screen.getByLabelText('Search'), { target: { value: 'A' } });
  expect(screen.getByTestId('window').dataset['screen']).toBe('view');
});

test('a panel zoom scales the text of its panel, and each panel keeps its place and width', async () => {
  await page.viewport(1280, 800);
  render(
    <Window panelZooms={{ sidebar: 150, main: 150, rail: 150, statusLine: 150 }} sidebar={<p data-testid="row">Row</p>}>
      <SessionLayout chat={<p data-testid="reply">Reply</p>} />
    </Window>,
  );

  expect(box('sidebar')).toEqual({ x: 8, y: 58, width: 292, height: 579 });
  expect(box('chat-column')).toEqual({ x: 310, y: 58, width: 648, height: 579 });
  expect(box('rail')).toEqual({ x: 968, y: 58, width: 304, height: 579 });
  expect(box('status-line')).toEqual({ x: 8, y: 645, width: 1264, height: 147 });
  expect(screen.getByTestId('row').getBoundingClientRect().height).toBeCloseTo(1.5 * 20.25, 0);
  expect(screen.getByTestId('reply').getBoundingClientRect().width).toBeLessThanOrEqual(648);
});

test('the Tab strip is the title bar: the drag band under it drags the window, it adds no drag region of its own that Tabs could inherit, and its right end is the place of the window buttons', async () => {
  await page.viewport(1280, 800);
  render(
    <Window>
      <SessionLayout chat={null} />
    </Window>,
  );

  expect(box('drag-band')).toEqual({ x: 0, y: 0, width: 1280, height: 52 });
  expect(getComputedStyle(screen.getByTestId('tab-strip')).getPropertyValue('app-region')).toBe('none');
  expect(box('window-buttons')).toEqual({ x: 1272, y: 0, width: 0, height: 50 });
});

test('the merged top bar has no row of its own: the content starts at the top, the rail button and the window buttons keep the top-right corner and drag the window, and the window gives their width to the row', async () => {
  await page.viewport(1280, 800);
  render(
    <Window merged onRailToggle={() => {}}>
      <SessionLayout chat={null} />
    </Window>,
  );

  expect(box('main-area').y).toBe(6);
  expect(box('tab-strip')).toEqual({ x: 1218, y: 0, width: 54, height: 50 });
  expect(box('window-buttons')).toEqual({ x: 1272, y: 0, width: 0, height: 50 });
  expect(getComputedStyle(screen.getByTestId('tab-strip')).getPropertyValue('app-region')).toBe('drag');
  await vi.waitFor(() => expect(screen.getByTestId('window').style.getPropertyValue('--merge-right')).toBe('54px'));
  expect(screen.getByTestId('window').style.getPropertyValue('--rail-room')).toBe('314px');
});

test.each([false, true])('the whole top band of the window drags the window, under the controls that come later, and the status line button and the rail button stand left of the window buttons, with merged %s', async (merged) => {
  await page.viewport(1280, 800);
  const { rerender } = render(
    <Window merged={merged} onRailToggle={() => {}} onStatusToggle={() => {}}>
      <SessionLayout chat={null} rail={<p>Rail</p>} />
    </Window>,
  );

  const band = screen.getByTestId('drag-band');
  expect(box('drag-band')).toEqual({ x: 0, y: 0, width: 1280, height: 52 });
  expect(getComputedStyle(band).getPropertyValue('app-region')).toBe('drag');
  expect(screen.getByTestId('window').firstElementChild).toBe(band);
  const status = screen.getByRole('button', { name: 'Hide the status line' });
  const rail = screen.getByRole('button', { name: 'Hide the Session rail' });
  for (const button of [status, rail]) expect(getComputedStyle(button).getPropertyValue('app-region')).toBe('no-drag');
  expect(status.getBoundingClientRect().right).toBeLessThanOrEqual(rail.getBoundingClientRect().left);
  expect(rail.getBoundingClientRect().right).toBeLessThanOrEqual(box('window-buttons').x);
  const main = box('main-area');

  rerender(
    <Window merged={merged} onRailToggle={() => {}} onStatusToggle={() => {}} statusHidden>
      <SessionLayout chat={null} rail={<p>Rail</p>} />
    </Window>,
  );
  expect(screen.queryByTestId('status-line')).toBeNull();
  expect(screen.getByRole('button', { name: 'Show the status line' }).getAttribute('aria-pressed')).toBe('false');
  expect(box('main-area').height).toBeGreaterThan(main.height + 90);
});

const blocks = (prefix: string, heights: number[]): ReactNode[] =>
  heights.map((height, index) => <div key={index} data-testid={`${prefix}${index}`} style={{ height, flex: 'none' }} />);

const slots = (spans: number[]): ReactNode[] =>
  spans.map((span, index) => <div key={index} data-testid={`slot${index}`} style={{ gridColumn: `span ${span}` }} />);

const scrolls = (testId: string): boolean => {
  const element = screen.getByTestId(testId);
  return element.scrollHeight > element.clientHeight && getComputedStyle(element).overflowY === 'auto';
};

test('stacks Modules in the Sidebar under its top Module, and the stack scrolls', async () => {
  await page.viewport(1280, 800);
  const { rerender } = render(
    <Window sidebarTop={<div data-testid="top" style={{ height: 120, flex: 'none' }} />} sidebar={blocks('module', [100, 100])}>
      <SessionLayout chat={null} />
    </Window>,
  );

  expect(box('top')).toEqual({ x: 8, y: 58, width: 292, height: 120 });
  expect(box('sidebar-modules')).toEqual({ x: 8, y: 186, width: 292, height: 500 });
  expect(box('module0')).toEqual({ x: 8, y: 186, width: 292, height: 100 });
  expect(box('module1')).toEqual({ x: 8, y: 294, width: 292, height: 100 });
  expect(scrolls('sidebar-modules')).toBe(false);

  rerender(
    <Window sidebarTop={<div data-testid="top" style={{ height: 120, flex: 'none' }} />} sidebar={blocks('module', Array(12).fill(100))}>
      <SessionLayout chat={null} />
    </Window>,
  );

  expect(scrolls('sidebar-modules')).toBe(true);
  expect(box('top')).toEqual({ x: 8, y: 58, width: 292, height: 120 });
  expect(box('sidebar')).toEqual({ x: 8, y: 58, width: 292, height: 628 });
});

test('stacks Modules in the Session rail, and the rail scrolls', async () => {
  await page.viewport(1280, 800);
  const { rerender } = render(
    <Window>
      <SessionLayout chat={null} rail={blocks('module', [100, 100])} />
    </Window>,
  );

  expect(box('module0')).toEqual({ x: 968, y: 58, width: 304, height: 100 });
  expect(box('module1')).toEqual({ x: 968, y: 166, width: 304, height: 100 });
  expect(scrolls('rail')).toBe(false);

  rerender(
    <Window>
      <SessionLayout chat={null} rail={blocks('module', Array(8).fill(100))} />
    </Window>,
  );

  expect(scrolls('rail')).toBe(true);
  expect(box('rail')).toEqual({ x: 968, y: 58, width: 304, height: 628 });
});

test.each([
  { size: [1280, 800], wide: { x: 8, y: 694, width: 311.5, height: 46 }, single: { x: 325.5, y: 694, width: 152.75, height: 46 }, next: { x: 8, y: 746, width: 946.5, height: 46 } },
  { size: [1024, 640], wide: { x: 8, y: 534, width: 247.5, height: 46 }, single: { x: 261.5, y: 534, width: 120.75, height: 46 }, next: { x: 8, y: 586, width: 754.5, height: 46 } },
])('places status line Modules in a grid of 8 × 2 slots at $size.0 × $size.1', async ({ size: [width = 0, height = 0], ...expected }) => {
  await page.viewport(width, height);
  render(
    <Window statusLine={slots([2, 1, 6])}>
      <SessionLayout chat={null} />
    </Window>,
  );

  expect(box('slot0')).toEqual(expected.wide);
  expect(box('slot1')).toEqual(expected.single);
  expect(box('slot2')).toEqual(expected.next);
});

test('puts a pane between the chat column and the Session rail, and the rail hides when the chat column would be narrower than 640 px', async () => {
  await page.viewport(1700, 800);
  render(
    <Window>
      <SessionLayout chat={null} pane={<div data-testid="diff-pane" style={{ width: 300 }} />} />
    </Window>,
  );

  expect(box('chat-column')).toEqual({ x: 310, y: 58, width: 758, height: 628 });
  expect(box('diff-pane')).toEqual({ x: 1078, y: 58, width: 300, height: 628 });
  expect(box('rail')).toEqual({ x: 1388, y: 58, width: 304, height: 628 });

  await page.viewport(1280, 800);
  await expect.poll(() => screen.queryByTestId('rail')).toBeNull();
  expect(box('chat-column')).toEqual({ x: 310, y: 58, width: 652, height: 628 });
});

function Overlay({ onClose, zoom = 100 }: { onClose(): void; zoom?: 25 | 100 | 500 }) {
  const [width, setWidth] = useState<number | null>(null);
  return (
    <Window panelZooms={{ main: zoom, rail: zoom }}>
      <SessionLayout chat={null} rail={<p>Rail</p>} railColumns={2} overlay overlayWidth={width} onOverlayWidth={setWidth} onOverlayClose={onClose} />
    </Window>
  );
}

test('with no room for the rail, the layout tells so, and the overlay shows the rail at the right over the chat with one column width, leaves 40% to the chat, drags until the chat keeps 200 px, and closes with Esc', async () => {
  await page.viewport(1079, 1869);
  const rooms: boolean[] = [];
  const onOverlayClose = vi.fn();
  const { rerender } = render(
    <Window>
      <SessionLayout chat={null} rail={<p>Rail</p>} railColumns={2} onRoom={(room) => rooms.push(room)} onOverlayClose={onOverlayClose} />
    </Window>,
  );
  await vi.waitFor(() => expect(rooms.at(-1)).toBe(false));
  expect(screen.queryByTestId('rail')).toBeNull();

  rerender(<Overlay onClose={onOverlayClose} />);
  expect(box('chat-column')).toEqual({ x: 310, y: 58, width: 761, height: 1697 });
  await vi.waitFor(() => expect(box('rail')).toEqual({ x: 1071 - 304, y: 58, width: 304, height: 1697 }));
  const edge = screen.getByRole('separator', { name: 'Session rail width' });
  drag(edge, { x: 760, y: 300 }, { x: 0, y: 300 });
  expect(box('rail')).toEqual({ x: 1071 - 551, y: 58, width: 551, height: 1697 });
  expect(box('rail').x - 10 - 310).toBe(200);
  act(() => fireEvent.doubleClick(edge));
  expect(box('rail').width).toBe(304);
  expect(closeTopPopup()).toBe(true);
  expect(onOverlayClose).toHaveBeenCalledTimes(1);

  await page.viewport(800, 900);
  await vi.waitFor(() => expect(box('rail')).toEqual({ x: 792 - 272, y: 58, width: 272, height: 728 }));
  expect(box('rail').x - 10 - 310).toBeGreaterThanOrEqual(0.4 * 482);

  for (const zoom of [25, 500] as const) {
    rerender(<Overlay onClose={onOverlayClose} zoom={zoom} />);
    await vi.waitFor(() => expect(box('rail')).toEqual({ x: 792 - 272, y: 58, width: 272, height: 728 }));
    expect(box('chat-column')).toEqual({ x: 310, y: 58, width: 482, height: 728 });
  }
});

test('shows a page in place of the Session view, with no pane place and no Session rail', async () => {
  await page.viewport(1280, 800);
  render(
    <Window>
      <Page>Search</Page>
    </Window>,
  );

  expect(box('page')).toEqual({ x: 310, y: 58, width: 962, height: 628 });
  expect(screen.queryByTestId('chat-column')).toBeNull();
  expect(screen.queryByTestId('pane-place')).toBeNull();
  expect(screen.queryByTestId('rail')).toBeNull();
});

test('spans the window-wide bars under the Tab strip', async () => {
  await page.viewport(1280, 800);
  render(
    <Window bars={<div data-testid="bar" style={{ height: 36 }} />}>
      <SessionLayout chat={null} />
    </Window>,
  );

  expect(box('bar')).toEqual({ x: 8, y: 58, width: 1264, height: 36 });
  expect(box('sidebar')).toEqual({ x: 8, y: 102, width: 292, height: 584 });
  expect(box('chat-column')).toEqual({ x: 310, y: 102, width: 648, height: 584 });
});

test('puts the terminal pane at the bottom of the chat column', async () => {
  await page.viewport(1280, 800);
  render(
    <Window>
      <SessionLayout chat={<div data-testid="chat" style={{ height: '100%' }} />} terminal={<div data-testid="terminal" style={{ height: 200 }} />} />
    </Window>,
  );

  expect(box('chat')).toEqual({ x: 311, y: 59, width: 646, height: 426 });
  expect(box('terminal')).toEqual({ x: 311, y: 485, width: 646, height: 200 });
});

test('gives the New Session page a summary area of Modules and the terminal pane at the bottom', async () => {
  await page.viewport(1280, 800);
  render(
    <Window>
      <SessionLayout chat={<NewSessionPage options={<div data-testid="options" style={{ height: 40 }} />} summary={blocks('module', [100, 100])} />} railShown={false} terminal={<div data-testid="terminal" style={{ height: 200 }} />} />
    </Window>,
  );

  const summary = box('summary-area');
  const form = box('options');
  expect(box('chat-column')).toEqual({ x: 310, y: 58, width: 962, height: 628 });
  expect(form).toMatchObject({ x: 431, width: 720 });
  expect(box('module0')).toEqual({ x: form.x, y: summary.y, width: form.width, height: 100 });
  expect(box('module1')).toEqual({ x: form.x, y: summary.y + 108, width: form.width, height: 100 });
  expect(box('terminal')).toEqual({ x: 311, y: 485, width: 960, height: 200 });
  expect(summary.y + summary.height).toBeLessThanOrEqual(485);
});

function drag(edge: HTMLElement, from: { x: number; y: number }, to: { x: number; y: number }): void {
  act(() => {
    edge.dispatchEvent(new PointerEvent('pointerdown', { clientX: from.x, clientY: from.y, pointerId: 1, bubbles: true, button: 0 }));
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: to.x, clientY: to.y, pointerId: 1, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: to.x, clientY: to.y, pointerId: 1, bubbles: true }));
  });
}

function Resizable({ hidden = false }: { hidden?: boolean }) {
  const [sidebarWidth, setSidebarWidth] = useState<number | null>(null);
  const [railWidth, setRailWidth] = useState<number | null>(null);
  return (
    <Window sidebarWidth={sidebarWidth} onSidebarWidth={setSidebarWidth} sidebarHidden={hidden}>
      <SessionLayout chat={null} railWidth={railWidth} onRailWidth={setRailWidth} />
    </Window>
  );
}

test('a drag of the Sidebar edge or of the rail edge grows it until the main area keeps 360 px, a narrow window cuts the shown width but keeps the stored one, and a double-click sets the default again', async () => {
  await page.viewport(1900, 800);
  render(<Resizable />);
  const sidebarEdge = screen.getByRole('separator', { name: 'Sidebar width' });

  drag(sidebarEdge, { x: 300, y: 300 }, { x: 400, y: 300 });
  expect(box('sidebar').width).toBe(392);
  drag(sidebarEdge, { x: 400, y: 300 }, { x: 1800, y: 300 });
  expect(box('sidebar').width).toBe(1514);
  expect(box('main-area').width).toBe(360);
  await vi.waitFor(() => expect(screen.queryByTestId('rail')).toBeNull());
  drag(sidebarEdge, { x: 1514, y: 300 }, { x: 0, y: 300 });
  expect(box('sidebar').width).toBe(200);

  const railEdge = await vi.waitFor(() => screen.getByRole('separator', { name: 'Session rail width' }));
  await vi.waitFor(() => expect(railEdge.getAttribute('aria-valuemax')).toBe('1304'));
  drag(railEdge, { x: 1500, y: 300 }, { x: 1400, y: 300 });
  expect(box('rail').width).toBe(404);
  drag(railEdge, { x: 1400, y: 300 }, { x: 0, y: 300 });
  expect(box('rail').width).toBe(1304);
  expect(box('chat-column').width).toBe(360);
  drag(railEdge, { x: 600, y: 300 }, { x: 1800, y: 300 });
  expect(box('rail').width).toBe(240);

  drag(railEdge, { x: 1600, y: 300 }, { x: 0, y: 300 });
  await page.viewport(1500, 800);
  await vi.waitFor(() => expect(box('rail').width).toBe(904));
  expect(box('chat-column').width).toBe(360);
  await page.viewport(1900, 800);
  await vi.waitFor(() => expect(box('rail').width).toBe(1304));

  act(() => fireEvent.doubleClick(sidebarEdge));
  act(() => fireEvent.doubleClick(railEdge));
  expect(box('sidebar').width).toBe(292);
  expect(box('rail').width).toBe(304);
});

test('a hidden Sidebar gives its place to the main area', async () => {
  await page.viewport(1280, 800);
  render(<Resizable hidden />);
  expect(screen.queryByTestId('sidebar')).toBeNull();
  expect(box('main-area')).toEqual({ x: 8, y: 58, width: 1264, height: 628 });
});

test('menus, dialogs, and their overlays take clicks over the title bar, and the chrome does not select its text while the chat view does', async () => {
  await page.viewport(1280, 800);
  render(
    <>
      <Window tabStrip={<p>Tabs</p>} sidebar={<p>Rows</p>} statusLine={<p>Status</p>}>
        <SessionLayout chat={<p data-testid="chat-text">Reply</p>} rail={<h2 data-testid="rail-title">Context</h2>} />
      </Window>
      <div role="menu" data-testid="menu" className="fixed top-0 left-0" />
      <div data-testid="overlay" className="no-drag fixed inset-0">
        <div role="dialog" data-testid="dialog" />
      </div>
    </>,
  );
  for (const testId of ['menu', 'overlay', 'dialog']) expect(getComputedStyle(screen.getByTestId(testId)).getPropertyValue('app-region')).toBe('no-drag');
  for (const testId of ['tab-strip', 'sidebar', 'status-line']) expect(getComputedStyle(screen.getByTestId(testId)).userSelect).toBe('none');
  expect(getComputedStyle(screen.getByTestId('chat-text')).userSelect).not.toBe('none');
});

test('the Sidebar keeps its scroll position when it hides and shows again', async () => {
  await page.viewport(1280, 800);
  const many = blocks('module', Array(12).fill(100));
  const { rerender } = render(
    <Window sidebar={many}>
      <SessionLayout chat={null} />
    </Window>,
  );
  screen.getByTestId('sidebar-modules').scrollTop = 300;
  fireEvent.scroll(screen.getByTestId('sidebar-modules'));
  rerender(
    <Window sidebar={many} sidebarHidden>
      <SessionLayout chat={null} />
    </Window>,
  );
  rerender(
    <Window sidebar={many}>
      <SessionLayout chat={null} />
    </Window>,
  );
  expect(screen.getByTestId('sidebar-modules').scrollTop).toBe(300);
});
