import { use, useState, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import './index.css';
import './compact/chat.css';
import { keyMap } from '@harness/protocol/keys';
import { PaneFrame, StatusLine, type Extensions } from './extensions.tsx';
import { KeyMap } from './keys.tsx';
import { NewSessionPage } from './NewSessionPage.tsx';
import { Page, SessionLayout, Window } from './Window.tsx';
import { closeTopPopup } from './popups.ts';
import { PhoneGoContext } from './compact/nav.ts';
import { takesKeys } from './compact/mode.ts';
import { Spinner } from './Spinner.tsx';
import { PhoneLayer, PhoneMenu, PhoneTitle } from './compact/screen.tsx';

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

test('the pointer can take the left edge of the Diff pane, so a drag changes its width', async () => {
  await page.viewport(1600, 800);
  const onChange = vi.fn();
  const pane = { id: 'diff-review.diff', title: 'Diff', extension: 'diff-review', component: () => <p>all changes</p> };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <Window>
        <SessionLayout chat={null} pane={<PaneFrame pane={pane} sessionId="s1" state={{}} width={500} fill={false} focus={0} onChange={onChange} onLeave={() => {}} />} />
      </Window>
    </KeyMap>,
  );
  const edge = screen.getByRole('separator', { name: 'Width of the Diff pane' });
  const { left, top, width, height } = edge.getBoundingClientRect();
  const at = { clientX: left + width / 2, clientY: top + height / 2, pointerId: 1 };

  expect(document.elementFromPoint(at.clientX, at.clientY)).toBe(edge);
  fireEvent.pointerDown(edge, at);
  fireEvent.pointerMove(edge, { ...at, clientX: at.clientX + 60 });
  expect(screen.getByRole('region', { name: 'Diff' }).getBoundingClientRect().width).toBe(440);
  fireEvent.pointerUp(edge, { ...at, clientX: at.clientX + 60 });
  expect(onChange).toHaveBeenCalledWith({ width: 440 });
});

test('the low status row drops the bars and the room between the Modules before it drops a Module, and it does not change its form again for some free pixels', async () => {
  await page.viewport(1200, 700);
  const bar = (name: string) => () => (
    <span className="status-brief">
      <span className="status-name">{name}</span>
      <span className="meter" />
      <span className="type-status-value w-10">50%</span>
    </span>
  );
  const modules = ['One', 'Two', 'Six', 'Ten'].map((name, at) => ({ id: name, title: name, extension: 'x', place: 'status-line' as const, slots: 1 as const, component: bar(name), ...(at === 3 ? { everywhere: true as const } : {}) }));
  const extensions: Extensions = { modules, pages: [], commands: [], runCommand: async () => false, settingsSections: [], settingIssues: () => [], chatRenderers: [], panes: [], chatHeaderItems: [], chatStripItems: [], turnEndItems: [], backgrounds: [], windowBackgrounds: [], newSessionActions: [], railParts: [] };
  render(
    <div data-testid="row" className="status-low" style={{ width: 800 }}>
      <StatusLine extensions={extensions} layout={modules.map((module) => module.id)} sessionId="s1" low={{ open: false, onOpen: () => {}, onKeepRows: () => {} }} />
    </div>,
  );
  const row = screen.getByTestId('row');
  const look = (): string => {
    const slots = screen.getAllByRole('region');
    return `${slots.filter((slot) => !slot.inert).length} ${(slots[0]?.querySelector('.meter') as HTMLElement).offsetWidth > 0 ? 'with bars' : 'without bars'}`;
  };
  const at = (width: number) => {
    row.style.width = `${width}px`;
    return expect.poll(look, { timeout: 3000 });
  };
  const wide = [...row.querySelectorAll<HTMLElement>('.slot')].reduce((sum, slot) => sum + slot.offsetWidth, 0) + 60;

  await at(wide).toBe('4 with bars');
  await at(wide - 30).toBe('4 without bars');
  row.style.width = `${wide}px`;
  await new Promise((done) => setTimeout(done, 80));
  expect(look()).toBe('4 without bars');
  await at(wide + 60).toBe('4 with bars');
  await at(wide - 260).toBe('3 without bars');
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

function Row({ to }: { to: string }) {
  const go = use(PhoneGoContext);
  return (
    <button type="button" onClick={() => go?.open({ title: 'Fix the build', sub: 'demo-game', to })}>
      Row
    </button>
  );
}

test('on the phone, a tap on a Session shows its title at once and hides the old chat, and Back goes to the list', async () => {
  await page.viewport(412, 800);
  const frame = (viewKey: string, title: string) => (
    <Window phone={{ viewKey, page: null, title }} sidebar={<Row to="s2" />}>
      <SessionLayout chat={<p data-testid="reply">{title}</p>} />
    </Window>
  );
  const { rerender } = render(frame('t1|s1', 'Old Session'));
  expect(screen.getByTestId('window').dataset['screen']).toBe('list');
  expect(screen.queryByTestId('reply')).toBeNull();
  await vi.waitFor(() => expect(screen.getByTestId('reply').checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true })).toBe(false), { timeout: 3000 });

  fireEvent.click(screen.getByRole('button', { name: 'Row' }));
  const view = within(screen.getByTestId('main-area'));
  expect(screen.getByTestId('window').dataset['screen']).toBe('view');
  expect(view.getByTestId('phone-title').textContent).toBe('Fix the build');
  expect(view.getByTestId('phone-sub').textContent).toBe('demo-game');
  expect(screen.getByTestId('reply').checkVisibility({ visibilityProperty: true })).toBe(false);

  rerender(frame('t1|s2', 'Fix the build now'));
  await vi.waitFor(() => expect(screen.getByTestId('reply').checkVisibility({ visibilityProperty: true })).toBe(true));
  expect(view.getByTestId('phone-title').textContent).toBe('Fix the build now');

  fireEvent.click(view.getByRole('button', { name: 'Back' }));
  expect(screen.getByTestId('window').dataset['screen']).toBe('list');
  expect(screen.getByTestId('reply').checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true })).toBe(false);
});

test('on the phone, Select all takes the messages of the chat, and not the small lines, the buttons, or the Prompt box', async () => {
  await page.viewport(412, 800);
  render(
    <Window phone={{ viewKey: 't1|s1', page: null, title: 'Fix the build' }} sidebar={<Row to="s1" />}>
      <SessionLayout
        chat={
          <>
            <div className="work-head">Worked 4s</div>
            <p>The build is fixed.</p>
            <div className="message-foot">12:40</div>
            <div className="chat-foot">
              <div contentEditable="plaintext-only" suppressContentEditableWarning />
              <button type="button">Opus 5.6</button>
            </div>
          </>
        }
      />
    </Window>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Row' }));
  document.execCommand('selectAll');
  expect(String(getSelection()).trim()).toBe('The build is fixed.');
  fireEvent.click(within(screen.getByTestId('main-area')).getByRole('button', { name: 'Back' }));
});

test('on the phone, the filter shows the list from its top, and the list has its old place when the filter is empty again', async () => {
  await page.viewport(412, 800);
  const frame = (sift: string, rows: number) => (
    <Window phone={{ viewKey: 't1|s1', page: null, title: 'Fix the build', sift }} sidebar={blocks('row', Array(rows).fill(100))}>
      <SessionLayout chat={null} />
    </Window>
  );
  const { rerender } = render(frame('', 60));
  const list = screen.getByTestId('sidebar-modules');
  list.scrollTop = 3000;
  await vi.waitFor(() => expect(list.scrollTop).toBe(3000));
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  rerender(frame('fix', 20));
  expect(list.scrollTop).toBe(0);
  list.scrollTop = 400;
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  rerender(frame('fix t', 15));
  expect(list.scrollTop).toBe(0);
  rerender(frame('', 60));
  expect(list.scrollTop).toBe(3000);
});

test('on the phone, Back on the Session list clears the filter first, and in a chat it goes to the list and keeps the filter', async () => {
  await page.viewport(412, 800);
  const App = () => {
    const [text, setText] = useState('fix');
    return (
      <Window phone={{ viewKey: 't1|s1', page: null, title: 'Fix the build', sift: text, onSiftClear: text === '' ? null : () => setText('') }} sidebar={<><p data-testid="text">{text}</p><Row to="s1" /></>}>
        <SessionLayout chat={null} />
      </Window>
    );
  };
  history.replaceState({ start: true }, '');
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Row' }));
  expect(screen.getByTestId('window').dataset['screen']).toBe('view');
  await vi.waitFor(() => expect(history.state).toEqual({ harnessBack: true }));
  history.back();
  await vi.waitFor(() => expect(screen.getByTestId('window').dataset['screen']).toBe('list'));
  expect(screen.getByTestId('text').textContent).toBe('fix');
  await vi.waitFor(() => expect(history.state).toEqual({ harnessBack: true }));
  history.back();
  await vi.waitFor(() => expect(screen.getByTestId('text').textContent).toBe(''));
  await vi.waitFor(() => expect(history.state).toEqual({ start: true }));
});

test('on the phone, a screen over the chat shows only its own rows in the menu of the bar, and Back brings the rows of the chat again', async () => {
  await page.viewport(412, 800);
  const Terminals = () => {
    const [open, setOpen] = useState(true);
    if (!open) return null;
    return (
      <PhoneLayer>
        <PhoneTitle title="Terminal" back={() => setOpen(false)} />
        <PhoneMenu items={[{ id: 'close', label: 'Close this Terminal' }]} />
      </PhoneLayer>
    );
  };
  render(
    <Window phone={{ viewKey: 't1|s1', page: null, title: 'Fix the build', menu: () => [[{ id: 'rename', label: 'Rename', run: () => null }]] }} sidebar={<Row to="s1" />}>
      <SessionLayout chat={<PhoneMenu items={[{ id: 'find', label: 'Find in the chat' }]} />} />
      <Terminals />
    </Window>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Row' }));
  const view = within(screen.getByTestId('main-area'));
  const rows = (): (string | null)[] => {
    fireEvent.click(view.getByRole('button', { name: 'More actions' }));
    const names = screen.getAllByRole('menuitem').map((item) => item.textContent);
    act(() => void closeTopPopup());
    return names;
  };
  expect(rows()).toEqual(['Close this Terminal']);
  fireEvent.click(view.getByRole('button', { name: 'Back' }));
  expect(view.getByTestId('phone-title').textContent).toBe('Fix the build');
  expect(rows()).toEqual(['Find in the chat', 'Rename']);
});

test('a field and the frame of another PC open the phone keyboard, and a button does not', () => {
  render(
    <>
      <input data-testid="opens" />
      <iframe data-testid="opens" title="travel-laptop" />
      <button type="button">Send</button>
    </>,
  );
  expect([...screen.getAllByTestId('opens'), screen.getByRole('button')].map(takesKeys)).toEqual([true, true, false]);
});

test('a finger on the edge of a panel moves the edge and never scrolls the page', async () => {
  await page.viewport(1280, 800);
  render(
    <Window>
      <SessionLayout chat={null} />
    </Window>,
  );
  for (const name of ['Sidebar width', 'Session rail width']) expect(getComputedStyle(screen.getByRole('separator', { name })).touchAction).toBe('none');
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
  expect(screen.getByTestId('row').getBoundingClientRect().height).toBeCloseTo(1.5 * 21, 0);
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

test('stacks Modules in the Session rail over its whole height', async () => {
  await page.viewport(1280, 800);
  render(
    <Window>
      <SessionLayout chat={null} rail={blocks('module', [100, 100])} />
    </Window>,
  );

  expect(box('module0')).toEqual({ x: 968, y: 58, width: 304, height: 100 });
  expect(box('module1')).toEqual({ x: 968, y: 166, width: 304, height: 100 });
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

test('in a low Tab group, the terminal pane gives way, so the Prompt box of the chat above it stays in view', async () => {
  await page.viewport(1280, 800);
  const low = (height: number) => (
    <div style={{ display: 'flex', height, width: 700 }}>
      <SessionLayout chat={<div data-testid="chat" style={{ height: '100%' }} />} railShown={false} terminal={<section data-testid="terminal" className="min-h-0 flex-initial" style={{ height: 260 }} />} />
    </div>
  );
  const { rerender } = render(low(402));
  expect([box('chat').height, box('terminal').height]).toEqual([260, 140]);

  rerender(low(262));
  expect([box('chat').height, box('terminal').height]).toEqual([140, 120]);

  rerender(low(602));
  expect([box('chat').height, box('terminal').height]).toEqual([340, 260]);
});

test('in a Tab group with no room for the chat and a pane, the pane fills the group, and the chat comes back when it closes', async () => {
  await page.viewport(1280, 800);
  const group = (width: number, open = true) => (
    <div style={{ display: 'flex', height: 600, width }}>
      <SessionLayout chat={<div data-testid="chat" style={{ height: '100%' }} />} railShown={false} pane={open && <div data-testid="diff-pane" className="flex-1" style={{ minWidth: 420 }} />} />
    </div>
  );
  const { rerender } = render(group(480));
  expect(box('diff-pane').width).toBe(480);
  const shows = () => screen.getByTestId('chat').checkVisibility({ visibilityProperty: true });
  expect([shows(), box('chat').width]).toEqual([false, 478]);

  rerender(group(480, false));
  expect([shows(), box('chat').width]).toEqual([true, 478]);

  rerender(group(790));
  await expect.poll(() => [box('chat-column').width, box('diff-pane').width]).toEqual([360, 420]);
});

test('while a pane or the terminal pane fills the place of the chat, the spinners of the chat stand still, and they turn again after that', async () => {
  await page.viewport(1280, 800);
  const session = (paneFill: boolean, terminalFill: boolean) => (
    <div style={{ display: 'flex', height: 600, width: 1000 }}>
      <SessionLayout chat={<Spinner />} railShown={false} pane={paneFill && <div className="flex-1" />} paneFill={paneFill} terminal={<div />} terminalFill={terminalFill} />
    </div>
  );
  const still = () => screen.getByTestId('spinner').hasAttribute('data-still');
  const { rerender } = render(session(false, false));
  await expect.poll(still).toBe(false);
  for (const [paneFill, terminalFill] of [[true, false], [false, false], [false, true], [false, false]] as const) {
    rerender(session(paneFill, terminalFill));
    await expect.poll(still).toBe(paneFill || terminalFill);
  }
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
  expect(form).toMatchObject({ x: 426, width: 720 });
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

test('a drag of the Sidebar edge or of the rail edge grows it until the main area keeps 360 px, a narrow window cuts the shown width so that the chat has 640 px but keeps the stored one, and a double-click sets the default again', async () => {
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
  await vi.waitFor(() => expect(box('rail').width).toBe(624));
  expect(box('chat-column').width).toBe(640);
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
