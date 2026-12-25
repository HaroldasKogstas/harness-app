import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import '../../ui/src/index.css';
import { userEvent } from 'vitest/browser';
import type { UiApi } from '@harness/extension-api';
import { FlowView } from './flow.tsx';
import type { Agent, FlowSession, shared } from './shared.ts';

afterEach(() => {
  cleanup();
  window.scrollTo(0, 0);
});

const api = { StartedMark: () => null, StateDot: () => <span className="dot" style={{ background: 'var(--live)' }} />, openSession: vi.fn() } as unknown as UiApi<typeof shared>;

const agent = (id: string, parent: string | null, name: string, type: string | null): Agent => ({ id, parent, name, type, model: 'Sonnet 4.6', effort: 'medium', state: 'running', detail: null, now: null, tokens: 1200, uses: 3, calls: [], startedAt: 0 });
const session: FlowSession = {
  sessionId: 's1',
  name: 'Fix the build',
  project: null,
  state: 'running',
  agents: [agent('s1', null, 'Fix the build', null), agent('a1', 's1', 'Read the build logs of the last run and of the test run', 'general-purpose'), agent('a2', 'a1', 'Find the failed step', 'general-purpose')],
  ticks: [],
};

const frames = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
const cut = (element: Element | null | undefined): boolean => element instanceof HTMLElement && element.scrollWidth > element.clientWidth;
const inside = (box: Element, part: Element): boolean => part.getBoundingClientRect().right <= box.getBoundingClientRect().right;

test.each([
  ['the part', { width: 480, height: 700 }, true],
  ['the page', { width: 1400, height: 800 }, false],
  ['a narrow page', { width: 700, height: 500 }, false],
])('a box of %s keeps its text at the size of the screen, and shows the whole model and effort', async (_, size, list) => {
  const { container } = render(
    <div className="flex flex-col" style={size}>
      <FlowView api={api} sessions={[session]} list={list} />
    </div>,
  );
  await frames();
  const boxes = [...container.querySelectorAll('[data-box]')];
  expect(boxes.length).toBe(3);
  for (const box of boxes) {
    const name = box.querySelector('.text-base') as HTMLElement;
    expect(Math.round(name.getBoundingClientRect().height)).toBe(17);
    expect(name.getBoundingClientRect().width).toBeGreaterThan(60);
    const value = box.querySelector('[data-kind-part="value"]');
    expect(value !== null && !cut(value) && inside(box, value)).toBe(true);
    expect(box.lastElementChild!.scrollHeight).toBeLessThanOrEqual(box.lastElementChild!.clientHeight);
    expect(box.lastElementChild!.getBoundingClientRect().height).toBeLessThan(box.getBoundingClientRect().height);
  }
});

test('a page at a small zoom shows fewer lines in a box, never smaller text, and the arrow keys bring the next box into view', async () => {
  const many: FlowSession = { ...session, agents: [agent('s1', null, 'Fix the build', null), ...Array.from({ length: 40 }, (_, index) => agent(`k${index}`, 's1', `Check the part ${index} of the demo`, 'Explore'))] };
  const { container, getByTestId, getByRole } = render(
    <div className="flex flex-col" style={{ width: 800, height: 600 }}>
      <FlowView api={api} sessions={[many]} />
    </div>,
  );
  await frames();
  const box = container.querySelector('[data-box="k0"]') as HTMLElement;
  expect(box.getBoundingClientRect().height).toBeLessThan(60);
  expect(Math.round((box.querySelector('.text-base') as HTMLElement).getBoundingClientRect().height)).toBe(17);
  expect(getByRole('img').getAttribute('aria-label')).toContain('Fix the build');
  const canvas = getByTestId('agents-canvas');
  act(() => void canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -1200, clientX: canvas.getBoundingClientRect().left + 20, clientY: canvas.getBoundingClientRect().top + 20, bubbles: true, cancelable: true })));
  await frames();
  await userEvent.tab();
  const seen = () => {
    const at = (document.activeElement as HTMLElement).getBoundingClientRect();
    const room = canvas.getBoundingClientRect();
    return at.left >= room.left && at.right <= room.right && at.top >= room.top && at.bottom <= room.bottom;
  };
  for (const key of ['{ArrowDown}', '{ArrowDown}', '{ArrowRight}', '{ArrowUp}']) {
    const before = document.activeElement;
    await userEvent.keyboard(key);
    await frames();
    expect(document.activeElement).not.toBe(before);
    expect(seen()).toBe(true);
  }
});

test('a resize of the Flow part keeps the size and the zoom of each box, and only the first show fits a narrow part', async () => {
  const { container, rerender } = render(
    <div className="flex flex-col" style={{ width: 700, height: 500 }}>
      <FlowView api={api} sessions={[session]} list />
    </div>,
  );
  await frames();
  const box = () => (container.querySelector('[data-box="a1"]') as HTMLElement).getBoundingClientRect();
  const zoom = () => container.querySelector('[data-testid="agents-zoom"]')?.textContent;
  const first = { width: box().width, left: box().left, zoom: zoom() };
  expect(first.zoom).toBe('100%');
  for (const width of [1100, 320, 700]) {
    rerender(
      <div className="flex flex-col" style={{ width, height: 500 }}>
        <FlowView api={api} sessions={[session]} list />
      </div>,
    );
    await frames();
    expect({ width: box().width, left: box().left, zoom: zoom() }).toEqual(first);
  }
  cleanup();
  const narrow = render(
    <div className="flex flex-col" style={{ width: 320, height: 500 }}>
      <FlowView api={api} sessions={[session]} list />
    </div>,
  );
  await frames();
  const k = Number.parseInt(narrow.container.querySelector('[data-testid="agents-zoom"]')?.textContent ?? '', 10);
  expect(k).toBeLessThan(100);
  const canvas = narrow.getByTestId('agents-canvas').getBoundingClientRect();
  const last = [...narrow.container.querySelectorAll('[data-box]')].map((item) => item.getBoundingClientRect().right);
  expect(Math.max(...last)).toBeLessThanOrEqual(canvas.right);
});
