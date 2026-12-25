import { createContext } from 'react';
import { appendLeaf, leavesOf, placeLeaf, RailTree, removeLeaf, type RailNode } from '@harness/protocol/rail-tree';
import { statusRowBreak, statusRowLimit } from '@harness/protocol/settings';

export type PanelGo = { arrange(id?: string): void; show(id: string): void; shown: { id: string; at: number } | null };

export type PanelOrder = { status: string[]; rows: number; tree: RailNode | null };

export const PanelGoContext = createContext<PanelGo | null>(null);

export const sessionNameModule = 'status-line.session';

const chatFirst = ['status-line.context', 'status-line.weekly', 'status-line.fable', 'status-line.git'];

export const phoneStatus = (layout: readonly string[]): string[] => [...chatFirst.filter((id) => layout.includes(id)), ...layout.filter((id) => id !== sessionNameModule && !chatFirst.includes(id))];

export function layoutWith(layout: readonly string[], order: readonly string[], id: string): string[] {
  const rest = layout.filter((item) => item !== id);
  const at = order.indexOf(id);
  if (at < 0) return rest;
  const before = rest.indexOf(order[at - 1] ?? '');
  const after = rest.indexOf(order[at + 1] ?? '');
  return rest.toSpliced(before >= 0 ? before + 1 : after >= 0 ? after : rest.length, 0, id);
}

export function treeWith(tree: RailNode | null, order: readonly string[], id: string): RailNode | null {
  const at = order.indexOf(id);
  if (at < 0) return removeLeaf(tree, id);
  const known = new Set(leavesOf(tree));
  const before = order[at - 1];
  const after = order[at + 1];
  if (before !== undefined && known.has(before)) return placeLeaf(tree, id, { id: before, side: 'bottom' });
  return after !== undefined && known.has(after) ? placeLeaf(tree, id, { id: after, side: 'top' }) : appendLeaf(tree, id);
}

export function firstOrderOf(text: string | null): PanelOrder | null {
  try {
    const { status, rows, tree } = JSON.parse(text ?? 'null') as PanelOrder;
    const known = RailTree.nullable().safeParse(tree);
    return Array.isArray(status) && typeof rows === 'number' && known.success ? { status, rows, tree: known.data } : null;
  } catch {
    return null;
  }
}

export const columnOfAll = (order: readonly string[]): RailNode => ({ dir: 'column', items: [...order], sizes: order.map(() => null) });

export function fitRows(layout: readonly string[], rows: number, placed: (layout: readonly string[], rows: number) => number): { layout: string[]; rows: number } {
  const ids = layout.filter((id) => id !== statusRowBreak);
  const known = ids.filter((id) => placed([id], 1) === 1);
  if (placed(layout, rows) === known.length) return { layout: [...layout], rows };
  const join = (lists: readonly string[][]): string[] => lists.flatMap((list, index) => (index === 0 ? list : [statusRowBreak, ...list]));
  let lists: string[][] = [[]];
  let count = 0;
  for (const id of ids) {
    const next = known.includes(id) ? count + 1 : count;
    const last = [...lists.slice(0, -1), [...(lists.at(-1) ?? []), id]];
    lists = placed(join(last), last.length) === next || lists.length === statusRowLimit ? last : [...lists, [id]];
    count = next;
  }
  return { layout: join(lists), rows: Math.max(rows, lists.length) };
}
