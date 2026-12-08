import { expect, test } from 'vitest';
import { createLanes, createLogParser, createVisibility, type RawCommit } from './lanes.ts';

function graph(history: Array<[string, string[]]>, head: string | null = null): string[] {
  const lanes = createLanes(head);
  return history.map(([sha, parents]) => {
    const row = lanes.add(sha, parents);
    const edges: string[] = [];
    for (let index = 0; index < row.edges.length; index += 4) edges.push(`${row.edges[index]}>${row.edges[index + 1]}${['|', 'in', 'out'][row.edges[index + 3] ?? 0]}c${row.edges[index + 2]}`);
    return `${sha} node ${row.node} c${row.color}: ${edges.join(' ')}`;
  });
}

test('a straight line keeps one lane and one color', () => {
  expect(
    graph([
      ['c', ['b']],
      ['b', ['a']],
      ['a', []],
    ]),
  ).toEqual(['c node 0 c0: 0>0outc0', 'b node 0 c0: 0>0inc0 0>0outc0', 'a node 0 c0: 0>0inc0']);
});

test('a merge splits into a new lane at its right, and the branch point joins it again', () => {
  expect(
    graph([
      ['m', ['b', 't']],
      ['t', ['a']],
      ['b', ['a']],
      ['a', []],
    ]),
  ).toEqual(['m node 0 c0: 0>0outc0 0>1outc1', 't node 1 c1: 0>0|c0 1>1inc1 1>1outc1', 'b node 0 c0: 0>0inc0 1>1|c1 0>0outc0', 'a node 0 c0: 0>0inc0 1>0inc1']);
});

test('an octopus merge opens one lane for each parent after the first', () => {
  expect(
    graph([
      ['m', ['a', 'x', 'y']],
      ['y', ['a']],
      ['x', ['a']],
      ['a', []],
    ]),
  ).toEqual(['m node 0 c0: 0>0outc0 0>1outc1 0>2outc2', 'y node 2 c2: 0>0|c0 1>1|c1 2>2inc2 2>2outc2', 'x node 1 c1: 0>0|c0 1>1inc1 2>2|c2 1>1outc1', 'a node 0 c0: 0>0inc0 1>0inc1 2>0inc2']);
});

test('two branches that cross in date order keep their lanes', () => {
  expect(
    graph([
      ['x2', ['x1']],
      ['y2', ['y1']],
      ['x1', ['base']],
      ['z1', ['base']],
      ['y1', ['base']],
      ['base', []],
    ]),
  ).toEqual([
    'x2 node 0 c0: 0>0outc0',
    'y2 node 1 c1: 0>0|c0 1>1outc1',
    'x1 node 0 c0: 0>0inc0 1>1|c1 0>0outc0',
    'z1 node 2 c2: 0>0|c0 1>1|c1 2>2outc2',
    'y1 node 1 c1: 0>0|c0 1>1inc1 2>2|c2 1>1outc1',
    'base node 0 c0: 0>0inc0 1>0inc1 2>0inc2',
  ]);
});

test('two roots end their lanes, and the HEAD commit takes its column as each other commit does, with the first color', () => {
  expect(
    graph(
      [
        ['other', ['root2']],
        ['main', ['root1']],
        ['root2', []],
        ['root1', []],
      ],
      'main',
    ),
  ).toEqual(['other node 0 c1: 0>0outc1', 'main node 1 c0: 0>0|c1 1>1outc0', 'root2 node 0 c1: 0>0inc1 1>0|c0', 'root1 node 0 c0: 0>0inc0']);
});

test('a line that ends between two lines moves each line right of it one column to the left in the lower half of the row', () => {
  expect(
    graph([
      ['a3', ['a2']],
      ['b2', ['a2']],
      ['c2', ['c1']],
      ['a2', ['a1']],
      ['c1', ['a1']],
      ['a1', []],
    ]),
  ).toEqual([
    'a3 node 0 c0: 0>0outc0',
    'b2 node 1 c1: 0>0|c0 1>1outc1',
    'c2 node 2 c2: 0>0|c0 1>1|c1 2>2outc2',
    'a2 node 0 c0: 0>0inc0 1>0inc1 2>1|c2 0>0outc0',
    'c1 node 1 c2: 0>0|c0 1>1inc2 1>1outc2',
    'a1 node 0 c0: 0>0inc0 1>0inc2',
  ]);
});

test('a root between two lines closes its column, and a merge edge goes to the new column of its lane', () => {
  expect(
    graph([
      ['x', ['x0']],
      ['y1', ['y']],
      ['z', ['z0']],
      ['y', []],
      ['w', ['w0']],
    ]).slice(3),
  ).toEqual(['y node 1 c1: 0>0|c0 1>1inc1 2>1|c2', 'w node 2 c3: 0>0|c0 1>1|c2 2>2outc3']);
  expect(
    graph([
      ['a', ['m']],
      ['b', ['m']],
      ['r', ['r0']],
      ['m', ['p', 'r0']],
    ]).at(-1),
  ).toBe('m node 0 c0: 0>0inc0 1>0inc1 2>1|c2 0>0outc0 0>1outc2');
});

function randomHistory(seed: number, count: number, width: number): Array<[string, string[]]> {
  let state = seed;
  const random = (): number => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
  let next = 0;
  const id = (): string => `c${next++}`;
  const pending: string[] = [id()];
  const rows: Array<[string, string[]]> = [];
  while (pending.length > 0) {
    const at = Math.floor(random() * pending.length);
    const sha = pending[at] as string;
    const roll = random();
    const other = pending[(at + 1 + Math.floor(random() * (pending.length - 1))) % pending.length] as string;
    if (rows.length >= count || (roll < 0.08 && pending.length > 1)) {
      pending.splice(at, 1);
      rows.push([sha, rows.length >= count || roll < 0.02 || other === sha ? [] : [other]]);
    } else if (roll < 0.16 && pending.length > 2) {
      const parents = [id(), other, ...(roll < 0.1 ? [pending[(at + 2) % pending.length] as string] : [])].filter((parent, index, list) => parent !== sha && list.indexOf(parent) === index);
      pending[at] = parents[0] as string;
      rows.push([sha, parents]);
    } else {
      pending[at] = id();
      rows.push([sha, [pending[at] as string]]);
      if (roll > 0.8 && pending.length < width) pending.push(id());
    }
  }
  return rows;
}

test('no row has an empty column left of a used column, the lines keep their order, and each line keeps its color', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const history = randomHistory(seed, 300, 12);
    const head = seed % 2 === 0 ? (history[Math.floor(history.length / 3)]?.[0] ?? null) : null;
    const lanes = createLanes(head);
    let above = new Map<number, number>();
    let moved = 0;
    for (const [sha, parents] of history) {
      const row = lanes.add(sha, parents);
      if (sha === head) expect(row.color).toBe(0);
      const top = new Map<number, number>();
      const bottom = new Map<number, number>();
      const passing: Array<[number, number]> = [];
      for (let index = 0; index < row.edges.length; index += 4) {
        const [from, to, color, kind] = row.edges.slice(index, index + 4) as [number, number, number, number];
        if (kind !== 2) top.set(from, color);
        if (kind !== 1) bottom.set(to, color);
        if (kind === 0) passing.push([from, to]);
        if (kind === 0 && from !== to) moved++;
      }
      const used = (columns: Iterable<number>): boolean => {
        const list = [...columns];
        return list.every((column) => column < list.length);
      };
      expect(used(new Set([...top.keys(), row.node]))).toBe(true);
      expect(used(bottom.keys())).toBe(true);
      passing.forEach(([, to], index) => expect(to).toBeGreaterThan(passing[index - 1]?.[1] ?? -1));
      expect(top).toEqual(above);
      above = bottom;
    }
    expect(moved).toBeGreaterThan(0);
  }
});

test('the log parser reads records that come in parts, with odd characters in the subject and a body', () => {
  const commits: RawCommit[] = [];
  const parser = createLogParser((commit) => commits.push(commit));
  const subject = 'Fix "quotes", tabs\tand ✓ ü 日本 <b>&amp; | \\ $HOME %s';
  const text = `${'a'.repeat(40)}\0${'b'.repeat(40)} ${'c'.repeat(40)}\0Zoë Ünal\0zoe@example.com\x001700000000\0${subject}\0Line one\n\nLine two\n\0${'b'.repeat(40)}\0\0Fixture\0f@example.com\x001600000000\0Root\0\0`;
  for (let index = 0; index < text.length; index += 7) parser.push(text.slice(index, index + 7));
  parser.end();
  expect(commits).toEqual([
    { sha: 'a'.repeat(40), parents: ['b'.repeat(40), 'c'.repeat(40)], author: 'Zoë Ünal', email: 'zoe@example.com', time: 1_700_000_000_000, subject, body: 'Line one\n\nLine two' },
    { sha: 'b'.repeat(40), parents: [], author: 'Fixture', email: 'f@example.com', time: 1_600_000_000_000, subject: 'Root', body: '' },
  ]);
});

function folded(history: Array<[string, string[]]>, options: { head?: string | null; tips?: string[]; collapsed?: string[]; lost?: boolean }): string[] {
  const visibility = createVisibility({ head: options.head ?? null, tips: options.tips ?? [], collapsed: options.collapsed ?? [], lost: options.lost ?? false });
  const lanes = createLanes(options.head ?? null);
  const out: string[] = [];
  for (const [sha, parents] of history) {
    const seen = visibility.see(sha, parents);
    if (!seen.show) {
      out.push(`${sha} hidden by ${seen.owner}`);
      continue;
    }
    const row = lanes.add(sha, seen.parents);
    const edges: string[] = [];
    for (let index = 0; index < row.edges.length; index += 4) edges.push(`${row.edges[index]}>${row.edges[index + 1]}${['|', 'in', 'out'][row.edges[index + 3] ?? 0]}`);
    out.push(`${sha}${seen.lost ? ' lost' : ''} node ${row.node}: ${edges.join(' ')}`);
  }
  return out;
}

const merged: Array<[string, string[]]> = [
  ['m', ['b', 't2']],
  ['t2', ['t1']],
  ['b', ['a']],
  ['t1', ['a']],
  ['a', []],
];

test('a folded merge hides the commits of its merged branch, and the lanes draw one straight line', () => {
  expect(folded(merged, { head: 'm', collapsed: ['m'] })).toEqual(['m node 0: 0>0out', 't2 hidden by m', 'b node 0: 0>0in 0>0out', 't1 hidden by m', 'a node 0: 0>0in']);
  expect(folded(merged, { head: 'm', collapsed: ['*'] })).toEqual(folded(merged, { head: 'm', collapsed: ['m'] }));
  expect(folded(merged, { head: 'm', collapsed: ['*', '!m'] })).toEqual(folded(merged, { head: 'm' }));
});

test('a commit of a folded merge stays when another shown commit reaches it, and HEAD never hides', () => {
  const history: Array<[string, string[]]> = [['x', ['t1']], ...merged];
  expect(folded(history, { head: 'm', collapsed: ['m'] })).toEqual(['x node 0: 0>0out', 'm node 1: 0>0| 1>1out', 't2 hidden by m', 'b node 1: 0>0| 1>1in 1>1out', 't1 node 0: 0>0in 1>1| 0>0out', 'a node 0: 0>0in 1>0in']);
  expect(folded(merged, { head: 't2', collapsed: ['m'] }).filter((line) => line.includes('hidden'))).toEqual([]);
});

test('a commit that only the reflog reaches is lost, and its parent on the branch is not', () => {
  expect(folded([['old', ['c']], ['c', ['b']], ['b', []]], { head: 'c', tips: ['c'], lost: true })).toEqual(['old lost node 0: 0>0out', 'c node 0: 0>0in 0>0out', 'b node 0: 0>0in']);
});
