import { expect, test } from 'vitest';
import { patchOf, withPatch } from './patch.ts';

const wire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

const round = (before: unknown, after: unknown): unknown => {
  const patch = patchOf(before, after);
  return patch === null ? before : withPatch(wire(before), wire(patch));
};

const tick = (at: number, status = 'ok') => ({ at, took: status === 'run' ? null : 40, agent: 'a1', status });

const session = (calls: number, ticks: number[]) => ({ sessionId: 's1', name: 'Fix the build', agents: [{ id: 's1', uses: 1, now: null, calls: [] }, { id: 'a1', uses: calls, now: { id: `c${calls}`, tool: 'Read' }, calls: Array.from({ length: Math.min(6, calls) }, (_, index) => ({ id: `c${calls - Math.min(6, calls) + index}`, tool: 'Read', label: 'part.ts' })) }], ticks: ticks.map((at) => tick(at, at === ticks.at(-1) ? 'run' : 'ok')) });

test('a patch turns the last value into the new one: new and dropped rows, a moved row, a changed field, a dropped field, and another type', () => {
  const pairs: Array<[unknown, unknown]> = [
    [session(8, [1, 2, 3, 4]), session(9, [2, 3, 4, 5])],
    [{ list: [{ id: 1 }, { id: 2 }, { id: 3 }] }, { list: [{ id: 9 }, { id: 3, unread: true }, { id: 1 }] }],
    [{ a: 1, b: { c: 2 } }, { b: { d: [1, 1, 2] } }],
    [{ a: [1, 2] }, { a: null }],
    [[], [{ id: 1 }]],
    [[{ id: 1 }], []],
    [4, { a: 1 }],
    [{ a: 1, b: undefined }, { a: 1, c: undefined, d: 0 }],
  ];
  for (const [before, after] of pairs) expect(round(before, after)).toEqual(wire(after));
  expect(patchOf(session(8, [1, 2]), session(8, [1, 2]))).toBeNull();
  expect(patchOf([{ id: 1 }, { id: 2 }], [{ id: 1 }])).not.toBeNull();
});

test('one more tool call of one agent sends only that call, not the whole picture', () => {
  const ticks = Array.from({ length: 300 }, (_, index) => index);
  const before = session(8, ticks);
  const after = session(9, [...ticks.slice(1), 300]);
  expect(JSON.stringify(after).length).toBeGreaterThan(14_000);
  expect(JSON.stringify(patchOf(before, after)).length).toBeLessThan(700);
});

test('a patch of another PC that does not fit is refused, and it cannot reach the prototype', () => {
  for (const patch of [null, 'x', ['list', [[0, 5]], {}], ['list', [[-1, 1]], {}], ['list', [[0, 1]], { 7: ['set', 1] }], ['fields', { a: ['fields', {}, []] }, []], ['other', 1]]) expect(() => withPatch([{ id: 1 }], patch)).toThrow('does not fit');
  expect(() => withPatch(Array.from({ length: 1000 }, () => 0), ['list', Array.from({ length: 300 }, () => [0, 1000]), {}])).toThrow('does not fit');
  const next = withPatch({ a: 1 }, JSON.parse('["fields",{"__proto__":["set",{"admin":true}]},[]]')) as { admin?: boolean };
  expect(next.admin).toBeUndefined();
  expect(({} as { admin?: boolean }).admin).toBeUndefined();
});
