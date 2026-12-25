import { expect, test } from 'vitest';
import { fit, layoutRows, ownRows, shares, stretchOf, tickStep } from './chart.tsx';
import type { Bar, Row, Turn } from './shared.ts';

const bar = (id: string, row: string, startedAt: number, endedAt?: number): Bar => ({ lane: 'files', id, row, tool: 'Read', label: id, startedAt, ...(endedAt === undefined ? {} : { endedAt }), status: endedAt === undefined ? 'run' : 'ok' });
const rows: Row[] = [
  { id: 'files', lane: 'files', title: 'Files', depth: 0 },
  { id: 'agent:k1', lane: 'agents', title: 'Find', depth: 1 },
];

test('calls at once in one row take their own tracks, a call that starts when another ends shares its track, the row grows for them, a running call keeps its track, and a Subagent row keeps one track', () => {
  const layout = layoutRows({ rows, bars: [bar('a', 'files', 0, 10), bar('b', 'files', 5, 8), bar('c', 'files', 9), bar('d', 'files', 20, 30), bar('e', 'files', 30, 31), bar('k', 'agent:k1', 0, 5), bar('k2', 'agent:k1', 1, 6)] });
  expect(['a', 'b', 'c', 'd', 'e'].map((id) => layout.tracks.get(id)?.track)).toEqual([0, 1, 1, 0, 0]);
  expect(layout.tracks.get('a')?.of).toBe(2);
  expect(layout.tracks.has('k')).toBe(false);
  expect([layout.tops.get('files'), layout.tops.get('agent:k1')]).toEqual([20, 20 + 6 + 2 * 16]);
  expect(layout.bottom).toBe(20 + 38 + 24);
});

test('with more calls at once than tracks, a call that must share a busy track ends the label room of the call under it, so two names never lie on each other', () => {
  const layout = layoutRows({ rows, bars: [bar('a', 'files', 0, 90), bar('b', 'files', 1, 90), bar('c', 'files', 2, 90), bar('d', 'files', 3, 90), bar('e', 'files', 20, 95), bar('f', 'files', 91, 99)] });
  expect(['a', 'b', 'c', 'd', 'e', 'f'].map((id) => layout.tracks.get(id))).toEqual([{ track: 0, of: 4, until: 20 }, { track: 1, of: 4 }, { track: 2, of: 4 }, { track: 3, of: 4 }, { track: 0, of: 4 }, { track: 1, of: 4 }]);
});

test('the times of the axis keep their distance for a Turn of any length, also of thousands of years after a wrong clock', () => {
  const day = 86_400_000;
  expect([10_000, 90_000, 7_200_000, 3 * day, 20 * day, 2_900_000 * day].map((span) => (tickStep(span, 330) / span) * 330 >= 56)).toEqual([true, true, true, true, true, true]);
  expect(tickStep(20 * day, 330)).toBe(4 * day);
});

test('a label shows whole, or cut with at least six letters, or not at all', () => {
  const letters = (count: number): number => count * 11 * 0.6 + 1;
  expect(fit('answer', letters(6), 11)).toBe('answer');
  expect(fit('answer', letters(5), 11)).toBe('');
  expect(fit('Build the clock', letters(7), 11)).toBe('Build…');
  expect(fit('Rebuild the clock', letters(9), 11)).toBe('Rebuild…');
});

test('an Agent call whose Subagent has a row of its own shows only there, and a call with no such row keeps its bar', () => {
  const calls: Bar[] = [{ ...bar('call1', 'agents', 0, 10), lane: 'agents' }, { ...bar('call2', 'agents', 0, 10), lane: 'agents' }];
  const own: Bar[] = [{ ...bar('k1:span', 'agent:k1', 0, 10), lane: 'agents', span: true, jump: 'call1' }, { ...bar('read', 'agent:k1', 1, 2), jump: 'call1' }];
  expect(ownRows({ bars: [...calls, ...own] }).map((each) => each.id)).toEqual(['call2', 'k1:span', 'read']);
});

test('the share of a lane counts calls at once one time', () => {
  const turn = { rows, bars: [bar('a', 'files', 0, 10), bar('b', 'files', 5, 20)] } as unknown as Turn;
  expect(shares(turn, 0)).toEqual([{ lane: 'files', ms: 20, part: 1 }]);
});

test('the share bar counts the wait for the model apart from the model output', () => {
  const model: Row = { id: 'model', lane: 'model', title: 'Model', depth: 0 };
  const turn = { rows: [model], bars: [{ ...bar('w', 'model', 0, 4), lane: 'wait' }, { ...bar('m', 'model', 4, 10), lane: 'model' }] } as unknown as Turn;
  expect(shares(turn, 0)).toEqual([
    { lane: 'wait', ms: 4, part: 0.4 },
    { lane: 'model', ms: 6, part: 0.6 },
  ]);
});

test('a taller part stretches the rows up to three times, and a part at its content height keeps them, and a lower part makes them a little lower before it scrolls', () => {
  const turn = { rows, bars: [bar('a', 'files', 0, 10), bar('b', 'files', 5, 8)] } as unknown as Turn;
  const natural = layoutRows(turn);
  expect(stretchOf(natural.bottom - 20, natural.bottom - 20)).toBe(1);
  expect(stretchOf(100, 90)).toBe(0.9);
  expect(stretchOf(100, 50)).toBe(0.75);
  expect(stretchOf(100, 1000)).toBe(3);
  const tall = layoutRows(turn, 2);
  expect([tall.heights.get('files'), tall.heights.get('agent:k1')]).toEqual([6 + 2 * 32, 48]);
  expect([tall.row, tall.track]).toEqual([48, 32]);
});

test('in a low part, the rows of the Subagents keep their height and the other rows give the room, so the chart does not push its legend out', () => {
  const lanes: Row[] = [{ id: 'model', lane: 'model', title: 'Model', depth: 0 }, rows[0]!, { id: 'agents', lane: 'agents', title: 'Agents', depth: 0 }, rows[1]!];
  const turn = { rows: lanes, bars: [bar('m', 'model', 0, 10), bar('a', 'files', 0, 10), bar('b', 'files', 5, 8), bar('k', 'agent:k1', 0, 5)] } as unknown as Turn;
  const natural = layoutRows(turn).bottom - 20;
  const room = natural - 10;
  const low = layoutRows(turn, stretchOf(natural, room, layoutRows(turn, 0).bottom - 20));
  expect([low.heights.get('agents'), low.heights.get('agent:k1')]).toEqual([16, 24]);
  expect(low.bottom - 20).toBeCloseTo(room);
});
