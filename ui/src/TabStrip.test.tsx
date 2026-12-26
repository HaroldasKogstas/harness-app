import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { keyMap } from '@harness/protocol/keys';
import type { TabsState } from '@harness/protocol/tabs';
import { KeyMap } from './keys.tsx';
import { TabStrip, tabDrag, tabForm, worktreeTail, type TabLabel } from './TabStrip.tsx';
import { useTabDrops } from './windowDrag.ts';

const state: TabsState = {
  tabs: [
    { id: 't1', sessionId: 's1', page: null },
    { id: 't2', sessionId: null, page: null },
    { id: 't3', sessionId: 's3', page: null },
  ],
  active: 't1',
  closed: [
    { id: 'c2', sessionId: 's5', page: null, closedAt: 2 },
    { id: 'c1', sessionId: 's4', page: null, closedAt: 1 },
  ],
};

const names: Record<string, TabLabel> = {
  s1: { project: 'the-motor', name: 'Fix the motor' },
  s3: { project: 'Harness', name: 'Chat view mockups' },
  s4: { project: 'Harness', name: 'Old work' },
  s5: { project: 'ReadingList', name: 'Router comparison' },
};

afterEach(cleanup);

const classes = (element: Element | undefined): string[] => [...(element?.classList ?? [])];

const labelOf = ({ sessionId }: { sessionId: string | null }): TabLabel => (sessionId === null ? { project: null, name: 'New Session' } : (names[sessionId] ?? { project: null, name: sessionId }));

function renderStrip(overrides: Partial<Parameters<typeof TabStrip>[0]> = {}) {
  const handlers = { onActivate: vi.fn(), onClose: vi.fn(), onNew: vi.fn(), onReopen: vi.fn() };
  render(<TabStrip state={state} labelOf={labelOf} {...handlers} {...overrides} />);
  return handlers;
}

test('each Tab has the two-line label: the Project line and the Session name, and a Tab with no Session shows "New Session"', () => {
  renderStrip();
  const tabs = screen.getAllByRole('tab');
  expect(tabs.map((tab) => tab.textContent)).toEqual(['the-motorFix the motor', 'New Session', 'HarnessChat view mockups']);
  expect(classes(within(tabs[0] as HTMLElement).getByText('the-motor'))).toContain('font-mono');
  expect(tabs[0]?.getAttribute('aria-selected')).toBe('true');
  expect(tabs[1]?.getAttribute('aria-selected')).toBe('false');
});

test('each Tab has ×, and × closes that Tab', () => {
  const { onClose, onActivate } = renderStrip();
  const closes = screen.getAllByRole('button', { name: 'Close Tab' });
  expect(closes).toHaveLength(3);
  fireEvent.click(closes[2] as HTMLElement);
  expect(onClose).toHaveBeenCalledWith('t3');
  expect(onActivate).not.toHaveBeenCalled();
});

test('the lock button shows on hover, shows always in the accent color while the Tab is locked, and a click toggles the lock without a switch of Tabs', () => {
  const onLock = vi.fn();
  const { onActivate } = renderStrip({ onLock, state: { ...state, tabs: state.tabs.map((tab) => (tab.id === 't3' ? { ...tab, locked: true } : tab)) } });
  const locks = screen.getAllByTestId('tab-lock-button');
  expect(locks.map((lock) => lock.getAttribute('aria-label'))).toEqual(['Lock Tab', 'Lock Tab', 'Unlock Tab']);
  expect(locks[2]?.getAttribute('aria-pressed')).toBe('true');
  fireEvent.mouseDown(locks[1] as HTMLElement, { button: 0 });
  fireEvent.click(locks[1] as HTMLElement);
  fireEvent.click(locks[2] as HTMLElement);
  expect(onLock.mock.calls).toEqual([
    ['t2', true],
    ['t3', false],
  ]);
  expect(onActivate).not.toHaveBeenCalled();
});

test('the Tabs of a strip keep the expanded form while they all fit at their full size, else all go to the squished form', () => {
  expect(tabForm([], 0)).toBe('expanded');
  expect(tabForm([{ left: 10, right: 200 }, { left: 206, right: 400 }], 390)).toBe('expanded');
  expect(tabForm([{ left: 10, right: 200 }, { left: 206, right: 400 }], 389.5)).toBe('expanded');
  expect(tabForm([{ left: 10, right: 200 }, { left: 206, right: 400 }], 388)).toBe('squished');
});

test('the strip carries the design of the setting, and the expanded form while it has room', () => {
  renderStrip({ design: 'edge' });
  expect(screen.getByRole('tablist').dataset).toMatchObject({ tabDesign: 'edge', tabForm: 'expanded' });
});

test('a click activates a Tab, and a middle-click closes it', () => {
  const { onClose, onActivate } = renderStrip();
  const tabs = screen.getAllByRole('tab');
  fireEvent.mouseDown(tabs[2] as HTMLElement, { button: 0 });
  expect(onActivate).toHaveBeenCalledWith('t3');
  fireEvent(tabs[1] as HTMLElement, new MouseEvent('auxclick', { bubbles: true, button: 1 }));
  expect(onClose).toHaveBeenCalledWith('t2');
});

test('the + button opens a new Tab', () => {
  const { onNew } = renderStrip();
  fireEvent.click(screen.getByRole('button', { name: 'New Tab' }));
  expect(onNew).toHaveBeenCalled();
});

test('the ▾ button lists all Tabs, then the closed Tabs newest first, and a click reopens a closed Tab or goes to an open Tab', () => {
  const { onReopen, onActivate } = renderStrip();
  fireEvent.click(screen.getByRole('button', { name: 'Tab list' }));
  const menu = screen.getByRole('menu');
  expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
    'the-motorFix the motor',
    'New Session',
    'HarnessChat view mockups',
    'ReadingListRouter comparison',
    'HarnessOld work',
  ]);
  expect(within(menu).getByText('Closed Tabs')).toBeTruthy();
  fireEvent.click(within(menu).getByRole('menuitem', { name: /Router comparison/ }));
  expect(onReopen).toHaveBeenCalledWith('c2');
  expect(screen.queryByRole('menu')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Tab list' }));
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /Chat view mockups/ }));
  expect(onActivate).toHaveBeenCalledWith('t3');
});

test('Esc of the key map closes the ▾ list while the focus is in it', () => {
  const handlers = { onActivate: vi.fn(), onClose: vi.fn(), onNew: vi.fn(), onReopen: vi.fn() };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <TabStrip state={state} labelOf={labelOf} {...handlers} />
    </KeyMap>,
  );
  const button = screen.getByRole('button', { name: 'Tab list' });
  fireEvent.click(button);
  fireEvent.keyDown(within(screen.getByRole('menu')).getAllByRole('menuitem')[0] as HTMLElement, { key: 'Escape', code: 'Escape' });

  expect(screen.queryByRole('menu')).toBeNull();
});

test('a Tab is as wide as its label until the row is full, then the widest Tabs shrink to 120 px, the row scrolls, and the strip parts take clicks inside the drag region', () => {
  renderStrip();
  const tab = screen.getAllByRole('tab')[0] as HTMLElement;
  expect(classes(tab)).toEqual(expect.arrayContaining(['max-w-max', 'flex-[1_1_0px]']));
  expect(classes(screen.getByRole('tablist'))).toContain('overflow-x-auto');
  expect(classes(screen.getByTestId('tab-row-shield'))).toEqual(expect.arrayContaining(['no-drag', 'pointer-events-none', 'absolute', 'inset-0']));
  expect(classes(screen.getByRole('button', { name: 'New Tab' }))).toContain('no-drag');
});

test('the full row hides its scrollbar, the wheel scrolls it, the active Tab scrolls into view, and a cut label shows its full text on hover', () => {
  const shown = vi.fn();
  Element.prototype.scrollIntoView = shown;
  try {
    const view = render(<TabStrip state={state} labelOf={labelOf} onActivate={vi.fn()} onClose={vi.fn()} onNew={vi.fn()} onReopen={vi.fn()} />);
    const row = screen.getByRole('tablist');
    expect(classes(row)).toContain('no-scrollbar');
    fireEvent.wheel(row, { deltaY: 120 });
    expect(row.scrollLeft).toBe(120);
    expect(shown.mock.contexts.at(-1)).toBe(screen.getAllByRole('tab')[0]);
    view.rerender(<TabStrip state={{ ...state, active: 't3' }} labelOf={labelOf} onActivate={vi.fn()} onClose={vi.fn()} onNew={vi.fn()} onReopen={vi.fn()} />);
    expect(shown.mock.contexts.at(-1)).toBe(screen.getAllByRole('tab')[2]);
    expect(screen.getAllByRole('tab')[2]?.getAttribute('title')).toBe('Chat view mockups\nHarness');
  } finally {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  }
});

test('the hover card of a Tab gives the longer text of a short name, the Project with its worktree, and the state in one line', () => {
  renderStrip({
    labelOf: (tab) => (tab.sessionId === 's1' ? { project: 'the-motor', name: 'Make the beam…', longName: '/grill-with-docs Make the beam brighter and wider', worktree: 'the-motor-beam' } : labelOf(tab)),
    stateOf: (tab) => (tab.sessionId === 's1' ? { words: ['Running', 'Keep going'] } : {}),
  });
  expect(screen.getAllByRole('tab').map((tab) => tab.getAttribute('title'))).toEqual(['/grill-with-docs Make the beam brighter and wider\nthe-motor · the-motor-beam\nRunning · Keep going', 'New Session', 'Chat view mockups\nHarness']);
});

test('the worktree part of a Tab leaves out a start that repeats the Project name, so the end of the worktree name stays readable', () => {
  expect(worktreeTail('demo-game', 'demo-game-worktree-03')).toBe('worktree-03');
  expect(worktreeTail('Demo-Game', 'demo-game_worktree-03')).toBe('worktree-03');
  expect(worktreeTail('demo', 'demographics')).toBe('demographics');
  expect(worktreeTail('demo-game', 'demo-game')).toBe('demo-game');
  expect(worktreeTail('demo-game', 'fix-the-build')).toBe('fix-the-build');
});

test('with the Tab filter, a strip shows the open Tab and each Tab with a state dot; a Tab stays under the pointer and goes when the pointer leaves the row; the ▾ list keeps all Tabs', () => {
  vi.useFakeTimers();
  try {
    const strip = (active: string, live: string[]) => <TabStrip state={{ ...state, active }} labelOf={labelOf} stateOf={(tab) => (live.includes(tab.id) ? { dot: <span className="dot" /> } : tab.sessionId === null ? {} : { dot: null })} onlyLive onActivate={() => {}} onClose={() => {}} onNew={() => {}} onReopen={() => {}} />;
    const shown = (): Array<string | null> => screen.getAllByRole('tab').map((tab) => tab.getAttribute('data-tab'));
    const { rerender } = render(strip('t1', ['t3']));
    expect(shown()).toEqual(['t1', 't3']);

    fireEvent.pointerDown(screen.getAllByRole('tab')[1] as HTMLElement);
    rerender(strip('t3', ['t3']));
    expect(shown()).toEqual(['t1', 't3']);
    fireEvent.mouseLeave(screen.getByRole('tablist'));
    expect(shown()).toEqual(['t3']);

    fireEvent.pointerMove(screen.getByRole('tablist'));
    rerender(strip('t3', []));
    rerender(strip('t2', []));
    expect(shown()).toEqual(['t2', 't3']);
    fireEvent.pointerMove(screen.getByRole('tablist'));
    rerender(strip('t3', []));
    expect(shown()).toEqual(['t2', 't3']);
    act(() => void vi.advanceTimersByTime(700));
    expect(shown()).toEqual(['t3']);

    fireEvent.click(screen.getByRole('button', { name: 'Tab list' }));
    expect(within(screen.getByRole('menu')).getAllByRole('menuitem')).toHaveLength(5);
  } finally {
    vi.useRealTimers();
  }
});

test('a Tab that closes in the middle of its drag ends the drag at the next move of the mouse', () => {
  const Parts = ({ tabs }: { tabs: TabsState['tabs'] }) => {
    const area = useRef<HTMLDivElement>(null);
    useTabDrops(area, { kind: 'group', id: 'g', tabs: tabs.map((tab) => tab.id), active: 't1' }, () => {});
    return (
      <div ref={area}>
        <TabStrip state={{ ...state, tabs }} labelOf={labelOf} onActivate={() => {}} onClose={() => {}} onNew={() => {}} onReopen={() => {}} />
      </div>
    );
  };
  const { rerender } = render(<Parts tabs={state.tabs} />);
  fireEvent.dragStart(screen.getAllByRole('tab')[2] as HTMLElement, { dataTransfer: { setData: () => {}, effectAllowed: 'none' } });
  expect([tabDrag.id, 'tabDrag' in document.documentElement.dataset]).toEqual(['t3', true]);
  rerender(<Parts tabs={state.tabs.slice(0, 2)} />);
  fireEvent.pointerMove(document.body, { buttons: 0 });
  expect([tabDrag.id, 'tabDrag' in document.documentElement.dataset]).toEqual([null, false]);
});
