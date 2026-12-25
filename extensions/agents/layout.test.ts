import { expect, test } from 'vitest';
import { boxHeight, boxWidth, layout, listBoxWidth, listLayout, movedView, nextBox, planFor, scaled, smallBoxHeight } from './layout.ts';
import type { Agent, FlowSession } from './shared.ts';

const agent = (id: string, parent: string | null): Agent => ({ id, parent, name: id, type: null, model: null, effort: null, state: 'running', detail: null, now: null, tokens: null, uses: 0, calls: [], startedAt: 0 });
const session = (sessionId: string, agents: Agent[]): FlowSession => ({ sessionId, name: sessionId, project: null, state: 'running', agents, ticks: [] });

test('a tree puts each parent centered over its children, and nested children one level lower', () => {
  const placed = layout([session('s', [agent('s', null), agent('a', 's'), agent('b', 's'), agent('c', 'b')])]);
  const box = (id: string) => placed.boxes.find((item) => item.agent.id === id);
  expect(box('a')?.y).toBe(box('b')?.y);
  expect(box('c')?.y).toBeGreaterThan(box('b')?.y ?? 0);
  expect(box('c')?.x).toBe(box('b')?.x);
  expect((box('s')?.x ?? 0) + boxWidth / 2).toBe(((box('a')?.x ?? 0) + (box('b')?.x ?? 0) + boxWidth) / 2);
  expect(box('a')!.x + boxWidth).toBeLessThan(box('b')!.x);
  expect(placed.edges.map((edge) => edge.id)).toEqual(['s>a', 's>b', 'b>c']);
  expect(placed.height).toBe(box('c')!.y + boxHeight);
});

test.each([2, 4, 8])('many subagents of one parent wrap into rows of %i, with no box on another box and no connector through a box', (wrap) => {
  const kids = Array.from({ length: 30 }, (_, index) => agent(`k${index}`, 's'));
  const placed = layout([session('s', [agent('s', null), ...kids, agent('deep', 'k5')])], { row: 2400, wrap });
  expect(placed.width).toBeLessThan((wrap + 1) * (boxWidth + 28));
  expect(new Set(placed.boxes.filter((box) => box.depth === 1).map((box) => box.y)).size).toBe(Math.ceil(30 / wrap));
  const overlap = (a: (typeof placed.boxes)[number], b: (typeof placed.boxes)[number]): boolean => a.x < b.x + boxWidth && b.x < a.x + boxWidth && a.y < b.y + boxHeight && b.y < a.y + boxHeight;
  expect(placed.boxes.some((a, i) => placed.boxes.some((b, j) => i < j && overlap(a, b)))).toBe(false);
  const through = (x: number, top: number, bottom: number): boolean => placed.boxes.some((box) => x > box.x && x < box.x + boxWidth && box.y < bottom && box.y + boxHeight > top);
  for (const edge of placed.edges) {
    expect(through(edge.from.x, edge.from.y + 1, edge.bend)).toBe(false);
    expect(placed.boxes.some((box) => edge.bend > box.y && edge.bend < box.y + boxHeight && Math.max(box.x, Math.min(edge.from.x, edge.to.x)) < Math.min(box.x + boxWidth, Math.max(edge.from.x, edge.to.x)))).toBe(false);
  }
});

test('Sessions sit side by side and wrap to a new row when the row is full, and a missing parent puts the subagent under the main agent', () => {
  const many = Array.from({ length: 10 }, (_, index) => session(`s${index}`, [agent(`s${index}`, null), agent(`x${index}`, 'gone')]));
  const placed = layout(many);
  const tops = new Set(placed.boxes.filter((box) => box.depth === 0).map((box) => box.y));
  expect(tops.size).toBeGreaterThan(1);
  expect(placed.edges.some((edge) => edge.id === 's0>x0')).toBe(true);
  const xs = placed.boxes.filter((box) => box.depth === 0).map((box) => box.x);
  expect(xs[1]).toBeGreaterThan(xs[0]!);
});

test('the row width of the Sessions follows the shape of the canvas, so fit all shows the boxes as large as it can', () => {
  const many = Array.from({ length: 6 }, (_, index) => session(`s${index}`, [agent(`s${index}`, null)]));
  expect(layout(many, planFor(many, { width: 1200, height: 800 })).width).toBeLessThanOrEqual(1200);
  expect(layout(many, planFor(many, { width: 3000, height: 400 })).width).toBeGreaterThan(1800);
});

test('the list layout for the narrow panel stacks the boxes, indents each child under its parent, and gives each box the same fixed width at each level', () => {
  const placed = listLayout([session('s', [agent('s', null), agent('a', 's'), agent('b', 's'), agent('c', 'a')]), session('t', [agent('t', null)])]);
  const box = (id: string) => placed.boxes.find((item) => item.agent.id === id)!;
  expect(placed.boxes.map((item) => item.agent.id)).toEqual(['s', 'a', 'c', 'b', 't']);
  expect([box('s').x, box('a').x, box('c').x, box('b').x]).toEqual([0, 28, 56, 28]);
  expect(placed.boxes.every((item) => item.width === listBoxWidth)).toBe(true);
  expect(placed.width).toBe(listBoxWidth + 2 * 28);
  const ys = placed.boxes.map((item) => item.y);
  expect(ys.every((y, index) => index === 0 || y >= ys[index - 1]! + smallBoxHeight)).toBe(true);
  const edge = placed.edges.find((item) => item.id === 's>b')!;
  expect(edge.to).toEqual({ x: box('b').x, y: box('b').y + smallBoxHeight / 2 });
  expect(placed.edges.every((item) => item.from.x < box(item.target).x)).toBe(true);
  expect(listLayout([session('s', [agent('s', null)])]).width).toBe(listBoxWidth);
});

test('the rows of the subagents follow the shape of the canvas, and small boxes take the place of large ones when these would not fit well', () => {
  const plan = (count: number, view: { width: number; height: number }) => planFor([session('s', [agent('s', null), ...Array.from({ length: count }, (_, index) => agent(`k${index}`, 's'))])], view);
  for (const count of [3, 5, 11, 30]) expect(plan(count, { width: 1000, height: 780 }).wrap % 2).toBe(0);
  expect(plan(30, { width: 2400, height: 940 }).wrap).toBeGreaterThan(4);
  expect(plan(30, { width: 700, height: 1400 }).wrap).toBeLessThan(4);
  expect(plan(5, { width: 1400, height: 800 }).form.height).toBe(boxHeight);
  expect(plan(11, { width: 1000, height: 780 }).form.height).toBeLessThan(boxHeight);
});

test('a new subagent keeps the rows while they still fit, so the boxes do not jump', () => {
  const view = { width: 1340, height: 940 };
  const of = (count: number) => [session('s', [agent('s', null), ...Array.from({ length: count }, (_, index) => agent(`k${index}`, 's'))])];
  let plan = planFor(of(1), view);
  let changes = 0;
  for (let count = 2; count <= 20; count++) {
    const next = planFor(of(count), view, plan);
    if (next !== plan) changes++;
    plan = next;
  }
  expect(changes).toBeLessThanOrEqual(4);
});

test('a smaller zoom makes the places and the boxes smaller in the same shape', () => {
  const placed = layout([session('s', [agent('s', null), agent('a', 's'), agent('b', 's')])]);
  const half = scaled(placed, 0.5);
  expect(half.boxes.map((box) => [box.x, box.y, box.width, box.height])).toEqual(placed.boxes.map((box) => [box.x / 2, box.y / 2, box.width / 2, box.height / 2]));
  expect(half.edges[0]).toMatchObject({ to: { x: placed.edges[0]!.to.x / 2, y: placed.edges[0]!.to.y / 2 }, length: placed.edges[0]!.length / 2 });
  expect(half.width).toBe(placed.width / 2);
  expect(scaled(placed, 1)).toBe(placed);
});

test('the arrow keys go to the next box in their direction', () => {
  const { boxes } = layout([session('s', [agent('s', null), agent('a', 's'), agent('b', 's'), agent('c', 's'), agent('d', 'c')])]);
  const go = (id: string, key: string) => nextBox(boxes, id, key)?.agent.id ?? null;
  expect(go('s', 'ArrowDown')).toBe('b');
  expect(go('b', 'ArrowRight')).toBe('c');
  expect(go('b', 'ArrowLeft')).toBe('a');
  expect(go('c', 'ArrowDown')).toBe('d');
  expect(go('a', 'ArrowUp')).toBe('s');
  expect(go('a', 'ArrowLeft')).toBeNull();
  expect(go('a', 'Enter')).toBeNull();
});

test('one finger moves the board, and two fingers zoom it around the point between them, inside the zoom limits', () => {
  const view = { x: 10, y: 20, k: 1 };
  expect(movedView(view, [{ x: 100, y: 100 }], [{ x: 130, y: 80 }], 0.15, 2)).toEqual({ x: 40, y: 0, k: 1 });
  const wider = movedView(view, [{ x: 100, y: 100 }, { x: 200, y: 100 }], [{ x: 80, y: 110 }, { x: 230, y: 110 }], 0.15, 2);
  expect(wider.k).toBe(1.5);
  expect((150 - view.x) / view.k).toBeCloseTo((155 - wider.x) / wider.k);
  expect((100 - view.y) / view.k).toBeCloseTo((110 - wider.y) / wider.k);
  expect(movedView(view, [{ x: 0, y: 0 }, { x: 10, y: 0 }], [{ x: 0, y: 0 }, { x: 900, y: 0 }], 0.15, 2).k).toBe(2);
});
