import { expect, test } from 'vitest';
import { amongAll, clampRatio, dropTarget, dropZone, groupsOf, homeOf, nextGroup, normalize, place, rects, removeTab, resize, shownFirst, splitFits, tabOrder, type DropGroup, type SplitNode, type TabGroup, type TabSplit, fitRatios } from './tab-groups.ts';

const ids = (): (() => string) => {
  let count = 0;
  return () => `n${++count}`;
};

const group = (id: string, tabs: string[], active = tabs[0] ?? ''): TabGroup => ({ kind: 'group', id, tabs, active });

const split = (id: string, dir: 'row' | 'column', first: SplitNode, second: SplitNode, ratio = 0.5): TabSplit => ({ kind: 'split', id, dir, ratio, first, second });

const shape = (node: SplitNode): unknown => (node.kind === 'group' ? `${node.id}[${node.tabs.join(',')}]${node.active}` : { [node.dir]: [shape(node.first), shape(node.second)] });

test('normalize makes one group of all Tabs when there is no layout', () => {
  expect(shape(normalize(null, ['a', 'b'], 'b', undefined, ids()))).toBe('n1[a,b]b');
});

test('normalize drops unknown and doubled Tabs, collapses an empty group, and puts a new Tab into the home group', () => {
  const layout = split('s', 'row', group('g1', ['a', 'gone']), split('s2', 'column', group('g2', ['b', 'a']), group('g3', ['x'])));
  expect(shape(normalize(layout, ['a', 'b', 'c'], 'a', 'g2', ids()))).toEqual({ row: ['g1[a]a', 'g2[b,c]b'] });
});

test('normalize moves the focus to the group that holds the active Tab and keeps the active Tab of each other group', () => {
  const layout = split('s', 'row', group('g1', ['a', 'b'], 'b'), group('g2', ['c', 'd'], 'c'));
  expect(shape(normalize(layout, ['a', 'b', 'c', 'd'], 'd', 'g1', ids()))).toEqual({ row: ['g1[a,b]b', 'g2[c,d]d'] });
});

test('normalize fixes a bad ratio and a lost group active Tab', () => {
  const layout = split('s', 'row', group('g1', ['a'], 'zz'), group('g2', ['b']), Number.NaN);
  const fixed = normalize(layout, ['a', 'b'], 'b', undefined, ids());
  expect(fixed.kind === 'split' && fixed.ratio).toBe(0.5);
  expect(shape(fixed)).toEqual({ row: ['g1[a]a', 'g2[b]b'] });
});

test('removeTab picks the neighbor in the group, and an empty group gives its space and the focus to the nearest group of its sibling', () => {
  const layout = split('s', 'row', split('s2', 'column', group('g1', ['a']), group('g2', ['b'])), group('g3', ['c', 'd', 'e'], 'e'));
  const inGroup = removeTab(layout, 'e');
  expect(inGroup.next).toBe('d');
  const left = removeTab(layout, 'b');
  expect(left.next).toBe('a');
  expect(shape(left.node as SplitNode)).toEqual({ row: ['g1[a]a', 'g3[c,d,e]e'] });
  const right = removeTab(split('s', 'row', group('g1', ['a']), split('s2', 'column', group('g2', ['b']), group('g3', ['c']))), 'a');
  expect(right.next).toBe('b');
  expect(removeTab(group('g1', ['a']), 'a').node).toBeNull();
});

test('while the Tab filter hides Tabs, the Tab that shows next follows a closed or a moved Tab, and a wanted Tab of another group does not count', () => {
  const two = split('s', 'row', group('g1', ['a', 'hidden', 'b'], 'a'), group('g2', ['c']));
  expect(removeTab(two, 'a', 'b').next).toBe('b');
  expect(removeTab(two, 'a').next).toBe('hidden');
  expect(removeTab(two, 'a', 'c').next).toBe('hidden');
  expect(shape(place(two, 'a', { group: 'g2' }, ids(), 'b'))).toEqual({ row: ['g1[hidden,b]b', 'g2[c,a]a'] });
});

test('while the Tab filter hides Tabs, a drop counts the Tabs that show, and the Tab goes to that place among all Tabs of the group', () => {
  const all = group('g1', ['h1', 'a', 'h2', 'b', 'h3']);
  const shown = new Set(['a', 'b', 'c']);
  const to = (tab: string, index: number): unknown => shape(place(split('s', 'row', all, group('g2', ['c', 'd'])), tab, amongAll(all, shown, tab, { group: 'g1', index }), ids()));
  expect(homeOf(shownFirst(all, shown), 'a')).toEqual({ group: 'g1', index: 0 });
  expect(homeOf(shownFirst(all, shown), 'b')).toEqual({ group: 'g1', index: 1 });
  expect(to('b', 0)).toEqual({ row: ['g1[h1,b,a,h2,h3]b', 'g2[c,d]c'] });
  expect(to('a', 1)).toEqual({ row: ['g1[h1,h2,b,a,h3]a', 'g2[c,d]c'] });
  expect(to('c', 1)).toEqual({ row: ['g1[h1,a,h2,c,b,h3]c', 'g2[d]d'] });
  expect(to('c', 2)).toEqual({ row: ['g1[h1,a,h2,b,c,h3]c', 'g2[d]d'] });
  expect(amongAll(all, new Set(['h1', 'a', 'h2', 'b', 'h3']), 'a', { group: 'g1', index: 3 })).toEqual({ group: 'g1', index: 3 });
  expect(amongAll(all, shown, 'a', { group: 'g1', side: 'left' })).toEqual({ group: 'g1', side: 'left' });
});

test('place splits a group at each side, moves a Tab into another group, and reorders inside a group', () => {
  const start = group('g1', ['a', 'b', 'c'], 'a');
  expect(shape(place(start, 'b', { group: 'g1', side: 'right' }, ids()))).toEqual({ row: ['g1[a,c]a', 'n1[b]b'] });
  expect(shape(place(start, 'b', { group: 'g1', side: 'top' }, ids()))).toEqual({ column: ['n1[b]b', 'g1[a,c]a'] });
  const two = split('s', 'row', group('g1', ['a', 'b']), group('g2', ['c']));
  expect(shape(place(two, 'c', { group: 'g1', index: 1 }, ids()))).toBe('g1[a,c,b]c');
  expect(shape(place(two, 'a', { group: 'g1', index: 1 }, ids()))).toEqual({ row: ['g1[b,a]a', 'g2[c]c'] });
  expect(shape(place(two, 'a', { group: 'g2', side: 'bottom' }, ids()))).toEqual({ row: ['g1[b]b', { column: ['g2[c]c', 'n1[a]a'] }] });
});

test('place does nothing for a side drop of the only Tab of its own group', () => {
  const two = split('s', 'row', group('g1', ['a', 'b']), group('g2', ['c']));
  expect(place(two, 'c', { group: 'g2', side: 'left' }, ids())).toBe(two);
});

test('any number of groups: four splits in turn keep each Tab once, in leaf order', () => {
  let layout: SplitNode = group('g1', ['a', 'b', 'c', 'd']);
  const newId = ids();
  layout = place(layout, 'b', { group: 'g1', side: 'right' }, newId);
  layout = place(layout, 'c', { group: 'g1', side: 'bottom' }, newId);
  layout = place(layout, 'd', { group: 'n1', side: 'bottom' }, newId);
  expect(groupsOf(layout)).toHaveLength(4);
  expect(tabOrder(layout)).toEqual(['a', 'c', 'b', 'd']);
  expect(nextGroup(layout, groupsOf(layout)[3]?.id ?? '')?.id).toBe('g1');
});

test('rects place each group and each split, and resize changes only its split', () => {
  const layout = split('s', 'row', group('g1', ['a']), split('s2', 'column', group('g2', ['b']), group('g3', ['c'])), 0.25);
  const placed = rects(layout);
  expect(placed.groups.map((item) => [item.group.id, item.rect])).toEqual([
    ['g1', { x: 0, y: 0, w: 0.25, h: 1 }],
    ['g2', { x: 0.25, y: 0, w: 0.75, h: 0.5 }],
    ['g3', { x: 0.25, y: 0.5, w: 0.75, h: 0.5 }],
  ]);
  expect(placed.splits.map((item) => item.split.id)).toEqual(['s', 's2']);
  const resized = resize(layout, 's2', 0.7);
  expect(resized.kind === 'split' && resized.ratio).toBe(0.25);
  expect(resized.kind === 'split' && resized.second.kind === 'split' && resized.second.ratio).toBe(0.7);
});

test('clampRatio keeps the minimum size of each side, also of a nested split', () => {
  const nested = split('s', 'row', group('g1', ['a']), split('s2', 'row', group('g2', ['b']), group('g3', ['c'])));
  expect(clampRatio(nested, 0.01, 2000)).toBeCloseTo(365 / 2000);
  expect(clampRatio(nested, 0.99, 2000)).toBeCloseTo(1 - 735 / 2000);
  expect(clampRatio(nested, 0.4, 2000)).toBe(0.4);
  expect(clampRatio(nested, 0.4, 1000)).toBe(0.5);
});

test('splitFits: a split needs room for two groups of the minimum size', () => {
  expect(splitFits('right', 729, 900)).toBe(false);
  expect(splitFits('left', 730, 900)).toBe(true);
  expect(splitFits('bottom', 2000, 329)).toBe(false);
  expect(splitFits('top', 300, 330)).toBe(true);
});

test('dropZone: the middle is the whole group, else the nearest edge decides', () => {
  expect(dropZone(0.5, 0.5)).toBe('center');
  expect(dropZone(0.1, 0.5)).toBe('left');
  expect(dropZone(0.9, 0.4)).toBe('right');
  expect(dropZone(0.5, 0.1)).toBe('top');
  expect(dropZone(0.4, 0.95)).toBe('bottom');
  expect(dropZone(0.2, 0.1)).toBe('top');
});

const boxes = (id: string, left: number, right: number, tabs: number, top = 0, bottom = 1000): DropGroup => ({
  group: id,
  box: { left, top, right, bottom },
  strip: { left, top, right, bottom: top + 46 },
  body: { left, top: top + 46, right, bottom },
  tabs: Array.from({ length: tabs }, (_, index) => ({ left: left + 10 + index * 166, right: left + 170 + index * 166 })),
});

const sideBySide = split('s', 'row', group('g1', ['a', 'b']), group('g2', ['c', 'd']));

const twoBoxes = [boxes('g1', 300, 1300, 1), boxes('g2', 1310, 2310, 2)];

test('dropTarget: the empty part of the top band of another group puts the Tab at the end of its strip', () => {
  expect(dropTarget(sideBySide, twoBoxes, 'a', 2000, 23)).toEqual({ group: 'g2', index: 2 });
  expect(dropTarget(sideBySide, twoBoxes, 'a', 2290, 44)).toEqual({ group: 'g2', index: 2 });
});

test('dropTarget: in a strip, the Tab goes before the first Tab whose middle is right of the pointer, with tolerance above and below the band', () => {
  expect(dropTarget(sideBySide, twoBoxes, 'a', 1320, 23)).toEqual({ group: 'g2', index: 0 });
  expect(dropTarget(sideBySide, twoBoxes, 'a', 1420, 23)).toEqual({ group: 'g2', index: 1 });
  expect(dropTarget(sideBySide, twoBoxes, 'a', 1482, 23)).toEqual({ group: 'g2', index: 1 });
  expect(dropTarget(sideBySide, twoBoxes, 'a', 1600, 23)).toEqual({ group: 'g2', index: 2 });
  expect(dropTarget(sideBySide, twoBoxes, 'a', 1420, -40)).toEqual({ group: 'g2', index: 1 });
  expect(dropTarget(sideBySide, twoBoxes, 'a', 1420, 53)).toEqual({ group: 'g2', index: 1 });
  expect(dropTarget(sideBySide, twoBoxes, 'a', 400, 23)).toEqual({ group: 'g1', index: 1 });
  expect(dropTarget(sideBySide, twoBoxes, 'a', 310, 23)).toEqual({ group: 'g1', index: 0 });
});

test('dropTarget: the body of a group splits at each side and takes the Tab in its middle', () => {
  expect(dropTarget(sideBySide, twoBoxes, 'a', 1350, 500)).toEqual({ group: 'g2', side: 'left' });
  expect(dropTarget(sideBySide, twoBoxes, 'a', 2290, 500)).toEqual({ group: 'g2', side: 'right' });
  expect(dropTarget(sideBySide, twoBoxes, 'a', 1800, 70)).toEqual({ group: 'g2', side: 'top' });
  expect(dropTarget(sideBySide, twoBoxes, 'a', 1800, 990)).toEqual({ group: 'g2', side: 'bottom' });
  expect(dropTarget(sideBySide, twoBoxes, 'a', 1800, 500)).toEqual({ group: 'g2' });
  expect(dropTarget(sideBySide, twoBoxes, 'a', 1250, 500)).toEqual({ group: 'g1', side: 'right' });
});

test('dropTarget: the gap between two groups belongs half to each', () => {
  expect(dropTarget(sideBySide, twoBoxes, 'a', 1304, 500)).toEqual({ group: 'g1', side: 'right' });
  expect(dropTarget(sideBySide, twoBoxes, 'a', 1306, 500)).toEqual({ group: 'g2', side: 'left' });
  expect(dropTarget(sideBySide, twoBoxes, 'a', 1305, 23)).toEqual({ group: 'g2', index: 0 });
});

test('dropTarget: what cannot happen shows what happens in its place', () => {
  expect(dropTarget(sideBySide, twoBoxes, 'a', 800, 500)).toEqual({ group: 'g1', index: 0 });
  const alone = split('s', 'row', group('g1', ['a']), group('g2', ['c', 'd']));
  expect(dropTarget(alone, twoBoxes, 'a', 1250, 500)).toEqual({ group: 'g1', index: 0 });
  const narrow = [boxes('g1', 300, 1300, 1), boxes('g2', 1310, 1810, 2)];
  expect(dropTarget(sideBySide, narrow, 'a', 1790, 500)).toEqual({ group: 'g2' });
  const low = [boxes('g1', 300, 1300, 1, 0, 300), boxes('g2', 1310, 2310, 2, 0, 300)];
  expect(dropTarget(sideBySide, low, 'a', 1800, 290)).toEqual({ group: 'g2' });
});

test('dropTarget: a point outside each group goes to the nearest edge of the nearest group', () => {
  expect(dropTarget(sideBySide, twoBoxes, 'a', 100, 500)).toEqual({ group: 'g1', side: 'left' });
  expect(dropTarget(sideBySide, twoBoxes, 'a', 100, 20)).toEqual({ group: 'g1', index: 0 });
  expect(dropTarget(sideBySide, twoBoxes, 'a', 2600, 500)).toEqual({ group: 'g2', side: 'right' });
  expect(dropTarget(sideBySide, twoBoxes, 'a', 2600, 20)).toEqual({ group: 'g2', index: 2 });
  expect(dropTarget(sideBySide, twoBoxes, 'a', 1800, 1100)).toEqual({ group: 'g2', side: 'bottom' });
  expect(dropTarget(sideBySide, twoBoxes, 'a', 2600, 1100)).toEqual({ group: 'g2', side: 'right' });
});

test('dropTarget: a group under another group has its own band, and the band of the top row reaches the top of the window', () => {
  const stacked = split('s', 'column', group('g1', ['a', 'b']), group('g2', ['c']));
  const stackedBoxes = [boxes('g1', 300, 1300, 2, 0, 495), boxes('g2', 300, 1300, 1, 505, 1000)];
  expect(dropTarget(stacked, stackedBoxes, 'a', 800, 520)).toEqual({ group: 'g2', index: 1 });
  expect(dropTarget(stacked, stackedBoxes, 'a', 800, 499)).toEqual({ group: 'g1', side: 'bottom' });
  expect(dropTarget(stacked, stackedBoxes, 'a', 800, -30)).toEqual({ group: 'g1', index: 2 });
});

test('dropTarget: a Tab from another window can go to each place, also to a side of a group with one Tab', () => {
  const alone = split('s', 'row', group('g1', ['a']), group('g2', ['c', 'd']));
  expect(dropTarget(alone, twoBoxes, 'x', 1250, 500)).toEqual({ group: 'g1', side: 'right' });
  expect(dropTarget(alone, twoBoxes, 'x', 800, 500)).toEqual({ group: 'g1' });
  expect(dropTarget(alone, twoBoxes, 'x', 800, 23)).toEqual({ group: 'g1', index: 1 });
});

test('dropTarget: the zone changes only when the pointer is 6 px inside the new zone', () => {
  const edge = 1310 + 250;
  expect(dropTarget(sideBySide, twoBoxes, 'a', edge + 3, 500)).toEqual({ group: 'g2' });
  expect(dropTarget(sideBySide, twoBoxes, 'a', edge + 3, 500, { group: 'g2', side: 'left' })).toEqual({ group: 'g2', side: 'left' });
  expect(dropTarget(sideBySide, twoBoxes, 'a', edge + 8, 500, { group: 'g2', side: 'left' })).toEqual({ group: 'g2' });
});

test('fitRatios gives each Tab group at least its least width in the space that there is, keeps a ratio that fits, and shares by the least widths when nothing fits', () => {
  const group = (id: string): TabGroup => ({ kind: 'group', id, tabs: [id], active: id });
  const wide: TabSplit = { kind: 'split', id: 's', dir: 'row', ratio: 0.85, first: group('a'), second: group('b') };
  const sides = (node: SplitNode, width: number): number[] => rects(fitRatios(node, width, 800)).groups.map(({ rect }) => Math.round(rect.w * width));
  expect(sides(wide, 3000)).toEqual([2550, 450]);
  expect(sides(wide, 1125)).toEqual([760, 365]);
  expect(sides(wide, 600)).toEqual([300, 300]);
  const nested: TabSplit = { kind: 'split', id: 'n', dir: 'row', ratio: 0.2, first: group('a'), second: { ...wide, id: 'inner', ratio: 0.5 } };
  expect(sides(nested, 1200)).toEqual([365, 418, 418]);
  const tall: TabSplit = { kind: 'split', id: 't', dir: 'column', ratio: 0.95, first: group('a'), second: group('b') };
  expect(Math.round((rects(fitRatios(tall, 900, 600)).groups[1]?.rect.h ?? 0) * 600)).toBe(165);
});
