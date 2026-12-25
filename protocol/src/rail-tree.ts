import { z } from 'zod';
import { scrollBars, standardBar, type ScrollBar } from './scroll-bars.ts';

export type RailDir = 'row' | 'column';

export type RailSplit = { dir: RailDir; items: RailNode[]; sizes: Array<number | null>; bar?: ScrollBar | undefined };

export type RailNode = string | RailSplit;

export type RailSide = 'left' | 'right' | 'top' | 'bottom';

export type RailDrop = { id: string; side: RailSide } | { edge: RailSide };

export const RailTree: z.ZodType<RailNode> = z.lazy(() =>
  z.union([z.string().min(1), z.object({ dir: z.enum(['row', 'column']), items: z.array(RailTree), sizes: z.array(z.number().positive().nullable()), bar: z.enum(scrollBars).optional() })]),
);

export const isSplit = (node: RailNode): node is RailSplit => typeof node !== 'string';

const dirOf = (side: RailSide): RailDir => (side === 'left' || side === 'right' ? 'row' : 'column');

const leading = (side: RailSide): boolean => side === 'left' || side === 'top';

const weight = (size: number | null | undefined): number => size ?? 1;

export function leavesOf(node: RailNode | null): string[] {
  if (node === null) return [];
  return isSplit(node) ? node.items.flatMap(leavesOf) : [node];
}

const holds = (node: RailNode, id: string): boolean => node === id || (isSplit(node) && node.dir === 'column' && node.items.length === 1 && node.items[0] === id);

const barred = (node: RailSplit, bar: ScrollBar | undefined): RailSplit => ({ dir: node.dir, items: node.items, sizes: node.sizes, ...(bar === undefined ? {} : { bar }) });

function withBar(node: RailNode, bar: ScrollBar | undefined): RailNode {
  if (bar === undefined) return node;
  if (!isSplit(node)) return { dir: 'column', items: [node], sizes: [null], bar };
  return node.dir === 'row' ? { ...node, items: node.items.map((item) => withBar(item, bar)) } : barred(node, node.bar ?? bar);
}

function tidyIn(node: RailNode, seen: Set<string>): RailNode | null {
  if (!isSplit(node)) {
    if (seen.has(node)) return null;
    seen.add(node);
    return node;
  }
  const kids: Array<{ node: RailNode; size: number | null }> = [];
  let bar = node.dir === 'column' ? node.bar : undefined;
  node.items.forEach((item, index) => {
    const kid = tidyIn(item, seen);
    const size = node.sizes[index] ?? null;
    if (kid === null) return;
    if (isSplit(kid) && kid.dir === node.dir) {
      bar ??= kid.bar;
      const total = kid.items.reduce((sum, _, at) => sum + weight(kid.sizes[at]), 0);
      kid.items.forEach((inner, at) => kids.push({ node: inner, size: node.dir === 'row' ? (weight(kid.sizes[at]) * weight(size)) / total : (kid.sizes[at] ?? null) }));
    } else kids.push({ node: kid, size });
  });
  if (kids.length === 0) return null;
  if (kids.length === 1) return withBar(kids[0]?.node ?? '', bar);
  return barred({ dir: node.dir, items: kids.map((kid) => kid.node), sizes: kids.map((kid) => (node.dir === 'column' && !isSplit(kid.node) ? null : kid.size)) }, bar);
}

export const tidy = (node: RailNode | null): RailNode | null => (node === null ? null : tidyIn(node, new Set()));

export function treeOfColumns(layout: readonly (readonly string[])[], widths: readonly (number | null)[] = []): RailNode | null {
  return tidy({ dir: 'row', items: layout.map((items) => ({ dir: 'column', items: [...items], sizes: items.map(() => null) })), sizes: layout.map((_, index) => widths[index] ?? null) });
}

function without(node: RailNode, id: string): RailNode | null {
  if (!isSplit(node)) return node === id ? null : node;
  const kept = node.items.map((item, index) => ({ item: without(item, id), size: node.sizes[index] ?? null })).filter((kid): kid is { item: RailNode; size: number | null } => kid.item !== null);
  return { ...node, items: kept.map((kid) => kid.item), sizes: kept.map((kid) => kid.size) };
}

export const removeLeaf = (tree: RailNode | null, id: string): RailNode | null => (tree === null ? null : tidy(without(tree, id)));

export function widthCount(node: RailNode | null, shows: (id: string) => boolean = () => true): number {
  if (node === null) return 0;
  if (!isSplit(node)) return shows(node) ? 1 : 0;
  const counts = node.items.map((item) => widthCount(item, shows));
  return node.dir === 'row' ? counts.reduce((sum, count) => sum + count, 0) : Math.max(0, ...counts);
}

function beside(node: RailNode, target: string, id: string, side: RailSide): RailNode {
  const dir = dirOf(side);
  const pair = (other: RailNode): RailSplit => ({ dir, items: leading(side) ? [id, other] : [other, id], sizes: dir === 'row' ? [1, 1] : [null, null] });
  if (!isSplit(node)) return node === target ? pair(node) : node;
  if (dir === 'row' && holds(node, target)) return pair(node);
  const at = node.items.findIndex((item) => (node.dir === 'row' ? holds(item, target) : item === target));
  if (at < 0) return { ...node, items: node.items.map((item) => beside(item, target, id, side)) };
  if (node.dir !== dir) return { ...node, items: node.items.map((item, index) => (index === at ? pair(item) : item)) };
  const into = leading(side) ? at : at + 1;
  return { ...node, items: [...node.items.slice(0, into), id, ...node.items.slice(into)], sizes: [...node.sizes.slice(0, into), dir === 'row' ? weight(node.sizes[at]) : null, ...node.sizes.slice(into)] };
}

function atEdge(node: RailNode, id: string, side: RailSide): RailNode {
  const dir = dirOf(side);
  if (isSplit(node) && node.dir === dir) {
    const size = dir === 'row' ? node.items.reduce((sum, _, index) => sum + weight(node.sizes[index]), 0) / node.items.length : null;
    return leading(side) ? { ...node, items: [id, ...node.items], sizes: [size, ...node.sizes] } : { ...node, items: [...node.items, id], sizes: [...node.sizes, size] };
  }
  const sizes = dir === 'row' ? (leading(side) ? [1, widthCount(node)] : [widthCount(node), 1]) : [null, null];
  return { dir, items: leading(side) ? [id, node] : [node, id], sizes };
}

export function placeLeaf(tree: RailNode | null, id: string, drop: RailDrop): RailNode | null {
  if ('id' in drop && drop.id === id) return tidy(tree);
  const rest = removeLeaf(tree, id);
  if (rest === null) return tidy(tree) ?? id;
  if ('edge' in drop) return tidy(atEdge(rest, id, drop.edge));
  if (!leavesOf(rest).includes(drop.id)) return tidy(tree);
  return tidy(beside(rest, drop.id, id, drop.side));
}

export function nodeAt(tree: RailNode | null, path: readonly number[]): RailNode | null {
  let node = tree;
  for (const index of path) node = node !== null && isSplit(node) ? (node.items[index] ?? null) : null;
  return node;
}

function update(node: RailNode, path: readonly number[], change: (node: RailNode) => RailNode): RailNode {
  const [index, ...rest] = path;
  if (index === undefined) return change(node);
  if (!isSplit(node)) return node;
  return { ...node, items: node.items.map((item, at) => (at === index ? update(item, rest, change) : item)) };
}

export function lastColumnPath(tree: RailNode | null): number[] {
  const path: number[] = [];
  let node = tree;
  while (node !== null && isSplit(node) && node.dir === 'row' && node.items.length > 0) {
    path.push(node.items.length - 1);
    node = node.items.at(-1) ?? null;
  }
  return path;
}

export function appendLeaf(tree: RailNode | null, id: string, path: readonly number[] = lastColumnPath(removeLeaf(tree, id))): RailNode | null {
  const rest = removeLeaf(tree, id);
  if (rest === null) return id;
  return tidy(update(rest, path, (node) => (isSplit(node) && node.dir === 'column' ? { ...node, items: [...node.items, id], sizes: [...node.sizes, null] } : { dir: 'column', items: [node, id], sizes: [null, null] })));
}

export function resizePair(tree: RailNode, path: readonly number[], left: number, right: number, share: number | null): RailNode {
  return update(tree, path, (node) => {
    if (!isSplit(node)) return node;
    const total = weight(node.sizes[left]) + weight(node.sizes[right]);
    const part = share === null ? total / 2 : total * Math.min(1, Math.max(0, share));
    return { ...node, sizes: node.items.map((_, index) => (index === left ? part : index === right ? total - part : (node.sizes[index] ?? null))) };
  });
}

export function setSize(tree: RailNode, path: readonly number[], index: number, size: number | null): RailNode {
  return update(tree, path, (node) => (isSplit(node) ? { ...node, sizes: node.items.map((_, at) => (at === index ? size : (node.sizes[at] ?? null))) } : node));
}

export const sideOf = (x: number, y: number): RailSide => (x < 0.25 ? 'left' : x > 0.75 ? 'right' : y < 0.5 ? 'top' : 'bottom');

export const barColumns = (tree: RailNode | null): number[][] => (tree === null ? [] : isSplit(tree) && tree.dir === 'row' ? tree.items.map((_, index) => [index]) : [[]]);

export function columnOf(tree: RailNode | null, id: string): number[] | null {
  const inside = (node: RailNode, path: number[], column: number[]): number[] | null => {
    if (!isSplit(node)) return node === id ? column : null;
    for (const [index, item] of node.items.entries()) {
      const at = [...path, index];
      const found = inside(item, at, node.dir === 'row' ? at : column);
      if (found !== null) return found;
    }
    return null;
  };
  return tree === null ? null : inside(tree, [], []);
}

export function barAt(tree: RailNode | null, path: readonly number[]): ScrollBar {
  for (let depth = path.length; depth >= 0; depth--) {
    const node = nodeAt(tree, path.slice(0, depth));
    if (node !== null && isSplit(node) && node.bar !== undefined) return node.bar;
  }
  return standardBar;
}

export function setBar(tree: RailNode, path: readonly number[], bar: ScrollBar): RailNode | null {
  const cleared = update(tree, path, (node) => (isSplit(node) && node.dir === 'column' ? barred(node, undefined) : node));
  return tidy(barAt(cleared, path) === bar ? cleared : update(cleared, path, (node) => withBar(node, bar)));
}
