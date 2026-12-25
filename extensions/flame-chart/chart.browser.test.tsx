import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import '../../ui/src/index.css';
import { RailPlace, type Extensions } from '../../ui/src/extensions.tsx';
import { PanelZoomsContext, Zoomed } from '../../ui/src/zoom.tsx';
import { FlameView } from './chart.tsx';
import type { Bar, Row, Turn } from './shared.ts';
import { useWidth } from './ui.tsx';

afterEach(cleanup);

const second = 1000;
const start = Date.parse('2026-11-27T14:25:00Z');
const rows: Row[] = [
  { id: 'model', lane: 'model', title: 'Model', depth: 0 },
  { id: 'files', lane: 'files', title: 'Files', depth: 0 },
  { id: 'shell', lane: 'shell', title: 'Shell', depth: 0 },
  { id: 'other', lane: 'other', title: 'Other', depth: 0 },
];
const bar = (row: string, lane: Bar['lane'], from: number, to: number, n: number): Bar => ({ lane, id: `${row}-${n}`, row, tool: row, label: row, startedAt: start + from * second, endedAt: start + to * second, status: 'ok' });
const bars: Bar[] = [
  ...Array.from({ length: 20 }, (_, n) => bar('model', n % 4 === 0 ? 'wait' : 'model', n * 11, n * 11 + 10, n)),
  ...[30, 50, 140, 150].map((at, n) => bar('files', 'files', at, at + 9, n)),
  ...[10, 14, 40, 110, 120, 125, 170].map((at, n) => bar('shell', 'shell', at, at + 8, n)),
  ...[5, 9, 60, 80].map((at, n) => bar('other', 'other', at, at + 1, n)),
];
const turn: Turn = { index: 1, startedAt: start, endedAt: start + 236 * second, lastAt: start + 236 * second, running: false, rows, bars };

function Part() {
  const [box, width] = useWidth();
  return (
    <div className="flex min-h-0 flex-1 flex-col font-mono text-xs leading-[18px]">
      <div ref={box} className="flex min-h-0 flex-1 flex-col gap-2">
        <p>Turn 1 of 1</p>
        <FlameView turn={turn} now={turn.lastAt} width={width} onPick={() => {}} />
      </div>
    </div>
  );
}

const extensions = { modules: [], railParts: [{ id: 'flame-chart.flame', extension: 'flame-chart', title: 'Timeline', component: Part, height: { min: 120, max: 1600 } }] } as unknown as Extensions;

const frames = (count: number): Promise<void> => new Promise((done) => {
  let left = count;
  const next = (): void => {
    left -= 1;
    if (left <= 0) done();
    else requestAnimationFrame(next);
  };
  requestAnimationFrame(next);
});

test('a scrollbar of the rail never changes the width of a rail part, so the Timeline that fills its part at the zoom of the window and the rail keeps one layout', async () => {
  await page.viewport(1200, 900);
  const { container } = render(
    <div style={{ zoom: 1.1 }}>
      <PanelZoomsContext value={{ rail: 90 }}>
        <Zoomed panel="rail" className="flex h-[800px] flex-col">
          <div style={{ width: 320 }} className="flex flex-col">
            <RailPlace extensions={extensions} tree="flame-chart.flame" sessionId="s1" collapsed={[]} onCollapsed={vi.fn()} focus={null} heights={{ 'flame-chart.flame': 279 }} />
          </div>
        </Zoomed>
      </PanelZoomsContext>
    </div>,
  );
  const boxes = [...container.querySelectorAll<HTMLElement>('[data-rail-part] .overflow-y-auto, [data-rail-column] > .overflow-y-auto')];
  expect(boxes.map((box) => getComputedStyle(box).scrollbarGutter)).toEqual(['stable', 'stable']);
  await frames(4);
  const layouts = new Set<string>();
  for (let k = 0; k < 10; k += 1) {
    await frames(1);
    layouts.add(`${container.querySelector('svg[role="img"]')?.getAttribute('width')} ${container.querySelector('svg[role="img"]')?.getAttribute('height')} ${container.querySelector('ul')?.offsetHeight}`);
  }
  expect(layouts.size).toBe(1);
});

test('a new Turn with one row keeps the height of the last Turn, so the Modules below do not jump, and a very tall Turn leaves no large empty part behind', async () => {
  await page.viewport(1200, 900);
  const short: Turn = { ...turn, index: 2, rows: rows.slice(0, 1), bars: bars.filter((item) => item.row === 'model') };
  const tall: Turn = { ...turn, rows: [...rows, ...Array.from({ length: 20 }, (_, at): Row => ({ id: `agent:${at}`, lane: 'agents', title: `Agent ${at}`, depth: 1 }))] };
  const place = (shown: Turn) => (
    <div data-testid="part" style={{ width: 320 }} className="flex flex-col">
      <FlameView turn={shown} now={shown.lastAt} width={320} onPick={() => {}} />
    </div>
  );
  const { getByTestId, rerender } = render(place(turn));
  const heightOf = async (shown: Turn): Promise<number> => {
    rerender(place(shown));
    await frames(4);
    return getByTestId('part').offsetHeight;
  };
  const first = await heightOf(turn);
  expect(await heightOf(short)).toBe(first);
  expect(await heightOf(turn)).toBe(first);
  expect(await heightOf(tall)).toBeGreaterThan(500);
  expect(await heightOf(short)).toBe(360);
});

test('a Timeline taller than its rail part keeps its natural height and never creeps one step each frame after its part gets lower', async () => {
  await page.viewport(1200, 900);
  const place = (height: number) => (
    <div style={{ zoom: 1.1 }}>
      <PanelZoomsContext value={{ rail: 90 }}>
        <Zoomed panel="rail" className="flex h-[800px] flex-col">
          <div style={{ width: 320 }} className="flex flex-col">
            <RailPlace extensions={extensions} tree="flame-chart.flame" sessionId="s1" collapsed={[]} onCollapsed={vi.fn()} focus={null} heights={{ 'flame-chart.flame': height }} />
          </div>
        </Zoomed>
      </PanelZoomsContext>
    </div>
  );
  const { container, rerender } = render(place(500));
  await frames(6);
  const tall = Number(container.querySelector('svg[role="img"]')?.getAttribute('height'));
  rerender(place(150));
  const heights: number[] = [];
  for (let k = 0; k < 40; k += 1) {
    await frames(1);
    heights.push(Number(container.querySelector('svg[role="img"]')?.getAttribute('height')));
  }
  expect(new Set(heights).size).toBeLessThanOrEqual(2);
  expect(heights.at(-1)).toBeLessThan(tall);
});
