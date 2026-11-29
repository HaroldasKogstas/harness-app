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

test('two roots end their lanes, and the HEAD lane waits in the first column with no line above its commit', () => {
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
  ).toEqual(['other node 1 c1: 1>1outc1', 'main node 0 c0: 1>1|c1 0>0outc0', 'root2 node 1 c1: 0>0|c0 1>1inc1', 'root1 node 0 c0: 0>0inc0']);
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
  expect(folded(history, { head: 'm', collapsed: ['m'] })).toEqual(['x node 1: 1>1out', 'm node 0: 1>1| 0>0out', 't2 hidden by m', 'b node 0: 0>0in 1>1| 0>0out', 't1 node 1: 0>0| 1>1in 1>1out', 'a node 0: 0>0in 1>0in']);
  expect(folded(merged, { head: 't2', collapsed: ['m'] }).filter((line) => line.includes('hidden'))).toEqual([]);
});

test('a commit that only the reflog reaches is lost, and its parent on the branch is not', () => {
  expect(folded([['old', ['c']], ['c', ['b']], ['b', []]], { head: 'c', tips: ['c'], lost: true })).toEqual(['old lost node 1: 1>1out', 'c node 0: 1>0in 0>0out', 'b node 0: 0>0in']);
});
