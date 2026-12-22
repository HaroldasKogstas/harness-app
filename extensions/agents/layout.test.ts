import { expect, test } from 'vitest';
import { boxHeight, boxWidth, fitLayout, layout, listBoxWidth, listLayout, smallBoxHeight } from './layout.ts';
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

test.each([4, 8])('many subagents of one parent wrap into rows of %i, with no box on another box and no connector through a box', (wrap) => {
  const kids = Array.from({ length: 30 }, (_, index) => agent(`k${index}`, 's'));
  const placed = layout([session('s', [agent('s', null), ...kids, agent('deep', 'k5')])], 2400, wrap);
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
  expect(fitLayout(many, { width: 1200, height: 800 }).width).toBeLessThanOrEqual(1200);
  expect(fitLayout(many, { width: 3000, height: 400 }).width).toBeGreaterThan(1800);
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

test('many subagents take longer rows on a wide canvas, so the boxes use its width, and four in a row stay when longer rows give little', () => {
  const kids = Array.from({ length: 30 }, (_, index) => agent(`k${index}`, 's'));
  const sessions = [session('s', [agent('s', null), ...kids])];
  const inRow = (view: { width: number; height: number }): number => {
    const { boxes } = fitLayout(sessions, view);
    const first = boxes.find((box) => box.depth === 1);
    return boxes.filter((box) => box.y === first?.y).length;
  };
  expect(inRow({ width: 1340, height: 940 })).toBeGreaterThan(4);
  expect(inRow({ width: 700, height: 1400 })).toBe(4);
});
