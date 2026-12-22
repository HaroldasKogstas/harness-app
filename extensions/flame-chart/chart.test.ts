import { expect, test } from 'vitest';
import { layoutRows, shares, stretchOf } from './chart.tsx';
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
  expect([layout.tops.get('files'), layout.tops.get('agent:k1')]).toEqual([20, 20 + 6 + 2 * 13]);
  expect(layout.bottom).toBe(20 + 32 + 24);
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
  expect(stretchOf(100, 50)).toBe(0.8);
  expect(stretchOf(100, 1000)).toBe(3);
  const tall = layoutRows(turn, 2);
  expect([tall.heights.get('files'), tall.heights.get('agent:k1')]).toEqual([6 + 2 * 26, 48]);
  expect([tall.row, tall.track]).toEqual([48, 26]);
});
