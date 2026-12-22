import { cleanup, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import './index.css';
import type { Tab, TabsState } from '@harness/protocol/tabs';
import { KeepWarmMark, TabWarmToggle } from './KeepWarmMark.tsx';
import { TabStrip, type TabMarks } from './TabStrip.tsx';

afterEach(cleanup);

const view = { until: Date.now() + 3_600_000, minutes: 55, next: Date.now() + 600_000, cacheAt: Date.now(), blocked: null };

const marksOf = (warm: boolean, onToggle: () => void): TabMarks => ({
  warm: <TabWarmToggle view={warm ? view : undefined} hours={10} minutes={55} onToggle={onToggle} />,
  ...(warm ? { icons: <KeepWarmMark view={view} /> } : {}),
});

const labelOf = ({ sessionId }: { sessionId: string | null }) => ({ project: 'demo-game', name: `Fix the build with the made-up Session ${sessionId}` });

function Strip({ tabs, warmOn = [] }: { tabs: Tab[]; warmOn?: string[] }) {
  const [state, setState] = useState<TabsState>({ tabs, active: tabs[0]?.id ?? '', closed: [] });
  const [warm, setWarm] = useState(warmOn);
  const toggle = (id: string) => () => setWarm((now) => (now.includes(id) ? now.filter((item) => item !== id) : [...now, id]));
  return <TabStrip state={state} labelOf={labelOf} stateOf={(tab) => marksOf(warm.includes(tab.id), toggle(tab.id))} onActivate={vi.fn()} onClose={vi.fn()} onNew={vi.fn()} onReopen={vi.fn()} onLock={(id, locked) => setState((now) => ({ ...now, tabs: now.tabs.map((tab) => (tab.id === id ? { ...tab, locked } : tab)) }))} design="top-row" />;
}

type Part = { box: DOMRect; icon: DOMRect; hit: boolean; opacity: string };

const buttonsOf = (tab: HTMLElement): HTMLElement[] => [tab.querySelector('[data-testid="tab-keep-warm"]'), tab.querySelector('.tab-lock'), tab.querySelector('.tab-close')] as HTMLElement[];

function parts(tab: HTMLElement): Part[] {
  return buttonsOf(tab).map((button) => {
    const icon = button.querySelector('svg')!.getBoundingClientRect();
    const hit = document.elementFromPoint(icon.left + icon.width / 2, icon.top + icon.height / 2);
    return { box: button.getBoundingClientRect(), icon, hit: hit !== null && button.contains(hit), opacity: getComputedStyle(button).opacity };
  });
}

const shown = (tab: HTMLElement) => expect.poll(() => parts(tab).map((part) => part.opacity)).toEqual(['1', '1', '1']);

test.each([
  ['expanded', 1400],
  ['squished', 300],
])('the Keep warm, lock, and close buttons of a locked Tab stand side by side in the %s form of the Top row design, with one even gap, and none covers another', async (form, width) => {
  render(
    <div style={{ width, display: 'flex' }}>
      <Strip
        tabs={[
          { id: 'off', sessionId: 'off', page: null, locked: true },
          { id: 'on', sessionId: 'on', page: null, locked: true },
        ]}
        warmOn={['on']}
      />
    </div>,
  );
  await expect.poll(() => document.querySelector('[data-tab-form]')?.getAttribute('data-tab-form')).toBe(form);
  for (const tab of screen.getAllByRole('tab')) {
    await userEvent.hover(tab);
    await shown(tab);
    const row = parts(tab).sort((a, b) => a.icon.left - b.icon.left);
    const [first, second, third] = row as [Part, Part, Part];
    expect(row.map((part) => part.hit), `${tab.dataset.tab}: each icon shows`).toEqual([true, true, true]);
    expect(first.box.right <= second.box.left + 0.5 && second.box.right <= third.box.left + 0.5, `${tab.dataset.tab}: no overlap`).toBe(true);
    expect(Math.abs(second.icon.left - first.icon.right - (third.icon.left - second.icon.right)), `${tab.dataset.tab}: one gap`).toBeLessThan(0.6);
    expect(third.icon.left - first.icon.right, `${tab.dataset.tab}: side by side`).toBeLessThan(3 * 12);
  }
});

test('in the squished form of the Top row design, a click on the Keep warm button or the lock button of a Tab moves no button of that Tab', async () => {
  render(
    <div style={{ width: 300, display: 'flex' }}>
      <Strip
        tabs={[
          { id: 'a', sessionId: 'a', page: null },
          { id: 'b', sessionId: 'b', page: null },
        ]}
      />
    </div>,
  );
  await expect.poll(() => document.querySelector('[data-tab-form]')?.getAttribute('data-tab-form')).toBe('squished');
  const tab = screen.getAllByRole('tab')[0] as HTMLElement;
  await userEvent.hover(tab);
  await shown(tab);
  const boxes = () => buttonsOf(tab).map((button) => JSON.stringify(button.getBoundingClientRect().toJSON()));
  const start = boxes();
  const [warm, lock] = buttonsOf(tab) as [HTMLElement, HTMLElement];
  for (const [button, pressed] of [
    [warm, 'true'],
    [lock, 'true'],
    [warm, 'false'],
    [lock, 'false'],
  ] as const) {
    await userEvent.click(button);
    await expect.poll(() => button.getAttribute('aria-pressed')).toBe(pressed);
    await shown(tab);
    expect(boxes(), `${button.getAttribute('aria-label')} pressed ${pressed}`).toEqual(start);
  }
});

test.each(['top-row', 'classic', 'icon-row', 'one-line', 'marks-first', 'edge'] as const)('in the %s design, while the pointer rests on the left end of a Tab of a strip a few pixels too narrow for the expanded form, the strip keeps its form and no Tab moves', async (design) => {
  await page.viewport(2560, 400);
  const tabs = Array.from({ length: 13 }, (_, index) => ({ id: `t${index}`, sessionId: `t${index}`, page: null }));
  render(
    <>
      <div data-testid="room" style={{ width: 2500, display: 'flex' }}>
        <TabStrip state={{ tabs, active: 't0', closed: [] }} labelOf={(tab) => ({ project: 'demo-game', name: `Fix ${tab.id}` })} stateOf={(tab) => marksOf(tab.id === 't9', vi.fn())} onActivate={vi.fn()} onClose={vi.fn()} onNew={vi.fn()} onReopen={vi.fn()} design={design} />
      </div>
      <div data-testid="rest" style={{ height: 100 }} />
    </>,
  );
  await userEvent.hover(screen.getByTestId('rest'));
  const strip = document.querySelector<HTMLElement>('[data-tab-form]')!;
  await expect.poll(() => strip.dataset.tabForm).toBe('expanded');
  const room = screen.getByTestId('room');
  room.style.width = `${screen.getByRole('button', { name: 'Tab list' }).getBoundingClientRect().right - room.getBoundingClientRect().left - 4}px`;
  await expect.poll(() => strip.dataset.tabForm).toBe('squished');
  const forms: string[] = [];
  new MutationObserver(() => forms.push(strip.dataset.tabForm ?? '')).observe(strip, { attributeFilter: ['data-tab-form'] });
  const tab = screen.getAllByRole('tab')[9] as HTMLElement;
  await userEvent.hover(tab, { position: { x: 23, y: 19 } });
  const left = tab.getBoundingClientRect().left;
  await new Promise((resolve) => setTimeout(resolve, 1000));
  expect(forms).toEqual([]);
  expect(tab.getBoundingClientRect().left).toBe(left);
  expect(tab.dataset.held).toBe('true');
});

test('the active Tab scrolls into view again when the Tab strip gets narrower, as when the window shrinks or the strip splits into groups', async () => {
  await page.viewport(1600, 400);
  const tabs = Array.from({ length: 20 }, (_, index) => ({ id: `t${index}`, sessionId: `t${index}`, page: null }));
  render(
    <div data-testid="room" style={{ width: 1200, display: 'flex' }}>
      <TabStrip state={{ tabs, active: 't19', closed: [] }} labelOf={(tab) => ({ project: 'demo-game', name: `Fix ${tab.id}` })} onActivate={vi.fn()} onClose={vi.fn()} onNew={vi.fn()} onReopen={vi.fn()} />
    </div>,
  );
  const strip = screen.getByRole('tablist');
  const active = screen.getAllByRole('tab')[19] as HTMLElement;
  const inView = (): boolean => active.getBoundingClientRect().left >= strip.getBoundingClientRect().left - 1 && active.getBoundingClientRect().right <= strip.getBoundingClientRect().right + 1;
  await expect.poll(inView).toBe(true);
  screen.getByTestId('room').style.width = '500px';
  await expect.poll(inView).toBe(true);
});

test('a double-click on the lock button or the close button of a Tab does not start the rename, and a double-click on the label does', async () => {
  const onEdit = vi.fn();
  render(<TabStrip state={{ tabs: [{ id: 't1', sessionId: 's1', page: null }], active: 't1', closed: [] }} labelOf={labelOf} onActivate={vi.fn()} onClose={vi.fn()} onNew={vi.fn()} onReopen={vi.fn()} onEdit={onEdit} />);
  const tab = screen.getByRole('tab');
  await userEvent.hover(tab);
  await userEvent.dblClick(tab.querySelector('.tab-lock') as HTMLElement);
  await userEvent.dblClick(tab.querySelector('.tab-close') as HTMLElement);
  expect(onEdit).not.toHaveBeenCalled();
  await userEvent.dblClick(tab.querySelector('.tab-name') as HTMLElement);
  expect(onEdit).toHaveBeenCalledWith('t1');
});

test('a middle-click closes a Tab also while the Tab strip scrolls, where a middle press starts the autoscroll of the browser', async () => {
  await page.viewport(1200, 400);
  const onClose = vi.fn();
  const tabs = Array.from({ length: 20 }, (_, index) => ({ id: `t${index}`, sessionId: `t${index}`, page: null }));
  render(
    <div style={{ width: 600, display: 'flex' }}>
      <TabStrip state={{ tabs, active: 't0', closed: [] }} labelOf={(tab) => ({ project: 'demo-game', name: `Fix ${tab.id}` })} onActivate={vi.fn()} onClose={onClose} onNew={vi.fn()} onReopen={vi.fn()} />
    </div>,
  );
  const strip = screen.getByRole('tablist');
  await expect.poll(() => strip.scrollWidth > strip.clientWidth).toBe(true);
  await userEvent.click(screen.getAllByRole('tab')[1] as HTMLElement, { button: 'middle' });
  expect(onClose).toHaveBeenCalledWith('t1');
});

test('after a click on × the next Tab takes the width and the place of the closed Tab, so a second click closes that Tab, and the widths go free when the pointer leaves the row', async () => {
  const closed: string[] = [];
  function Closing() {
    const [tabs, setTabs] = useState<Tab[]>(['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id, sessionId: id, page: null })));
    return (
      <TabStrip
        state={{ tabs, active: 'a', closed: [] }}
        labelOf={(tab) => ({ project: 'demo-game', name: tab.id === 'c' ? 'Go' : `Fix the build of ${tab.id}` })}
        onActivate={vi.fn()}
        onClose={(id) => {
          closed.push(id);
          setTabs((now) => now.filter((tab) => tab.id !== id));
        }}
        onNew={vi.fn()}
        onReopen={vi.fn()}
        design="top-row"
      />
    );
  }
  render(
    <div style={{ width: 1200, display: 'flex' }}>
      <Closing />
    </div>,
  );
  const tabOf = (id: string): HTMLElement => document.querySelector(`[data-tab="${id}"]`)!;
  await userEvent.hover(tabOf('b'));
  const spot = tabOf('b').querySelector('.tab-close')!.getBoundingClientRect();
  const at = { x: spot.left + spot.width / 2, y: spot.top + spot.height / 2 };
  await userEvent.click(tabOf('b').querySelector('.tab-close')!);
  await expect.poll(() => closed).toEqual(['b']);
  await expect.poll(() => document.elementFromPoint(at.x, at.y)?.closest('.tab-close')?.closest('[data-tab]')?.getAttribute('data-tab')).toBe('c');
  await userEvent.click(tabOf('c').querySelector('.tab-close')!);
  await expect.poll(() => document.elementFromPoint(at.x, at.y)?.closest('.tab-close')?.closest('[data-tab]')?.getAttribute('data-tab')).toBe('d');
  expect(tabOf('d').dataset['held']).toBeDefined();
  await userEvent.unhover(tabOf('d'));
  await expect.poll(() => tabOf('d').dataset['held']).toBeUndefined();
});
