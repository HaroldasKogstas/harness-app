import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import '../../ui/src/index.css';
import type { UiApi } from '@harness/extension-api';
import { FlowView } from './flow.tsx';
import type { Agent, FlowSession, shared } from './shared.ts';

afterEach(cleanup);

const api = { StateDot: () => <span className="dot" style={{ background: 'var(--live)' }} />, openSession: vi.fn() } as unknown as UiApi<typeof shared>;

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
const parts = (box: Element) => ({
  name: box.querySelector('.font-sans'),
  type: box.querySelector('[data-kind-part="type"]'),
  values: [...box.querySelectorAll('[data-kind-part="value"]')],
});
const inside = (box: Element, part: Element): boolean => part.getBoundingClientRect().right <= box.getBoundingClientRect().right;

const firstChars = (element: Element, count: number): number => {
  const range = document.createRange();
  const text = element.firstChild as Text;
  range.setStart(text, 0);
  range.setEnd(text, Math.min(count, text.length));
  return range.getBoundingClientRect().width;
};

test('a list box shows a type of 15 characters, the model, the effort, and at least 20 characters of the name in full', async () => {
  const { container } = render(
    <div className="flex flex-col" style={{ width: 900, height: 700 }}>
      <FlowView api={api} sessions={[session]} list />
    </div>,
  );
  await frames();
  for (const box of container.querySelectorAll('[data-box]')) {
    const { name, type, values } = parts(box);
    expect(cut(type)).toBe(false);
    expect((name as HTMLElement).clientWidth).toBeGreaterThanOrEqual(Math.floor(firstChars(name!, 20)));
    expect(values.every((value) => inside(box, value))).toBe(true);
  }
  expect(cut(parts(container.querySelector('[data-box="a2"]')!).name)).toBe(false);
});

test('a page box cuts the type first, keeps the model and the effort whole, and keeps about 17 characters of the name', async () => {
  const { container } = render(
    <div className="flex flex-col" style={{ width: 1400, height: 800 }}>
      <FlowView api={api} sessions={[session]} />
    </div>,
  );
  await frames();
  const box = container.querySelector('[data-box="a1"]') as HTMLElement;
  const { name, type, values } = parts(box);
  expect(cut(type)).toBe(true);
  if (cut(name)) expect(Math.round((type as HTMLElement).getBoundingClientRect().width)).toBe(Math.round(Number.parseFloat(getComputedStyle(type as HTMLElement).minWidth)));
  expect(values.map((value) => value.textContent)).toEqual([' · Sonnet 4.6', ' · medium']);
  expect(values.every((value) => !cut(value) && inside(box, value))).toBe(true);
  expect(Math.ceil(name!.getBoundingClientRect().width)).toBeGreaterThanOrEqual(Math.floor(firstChars(name!, 17)));
});

test('a resize of the Flow part keeps the size and the zoom of each box, and only the first show fits a narrow part', async () => {
  const { container, rerender } = render(
    <div className="flex flex-col" style={{ width: 700, height: 500 }}>
      <FlowView api={api} sessions={[session]} list />
    </div>,
  );
  await frames();
  const box = () => (container.querySelector('[data-box="a1"]') as HTMLElement).getBoundingClientRect();
  const zoom = () => container.querySelector('.w-\\[5ch\\]')?.textContent;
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
  const k = Number.parseInt(narrow.container.querySelector('.w-\\[5ch\\]')?.textContent ?? '', 10);
  expect(k).toBeLessThan(100);
  const canvas = narrow.getByTestId('agents-canvas').getBoundingClientRect();
  const last = [...narrow.container.querySelectorAll('[data-box]')].map((item) => item.getBoundingClientRect().right);
  expect(Math.max(...last)).toBeLessThanOrEqual(canvas.right);
});
