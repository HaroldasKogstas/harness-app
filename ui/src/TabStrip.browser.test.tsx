import { cleanup, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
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
