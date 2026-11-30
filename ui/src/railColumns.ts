import { defaultRailLayout } from '@harness/protocol/settings';

export type Column = { items: string[]; width: number | null };

export const columnsOf = (layout: readonly (readonly string[])[], widths: readonly (number | null)[]): Column[] => layout.map((items, index) => ({ items: [...items], width: widths[index] ?? null }));

export function withParts(columns: readonly Column[], parts: readonly string[], defaults: readonly (readonly string[])[] = defaultRailLayout): Column[] {
  const next = columns.map((column) => ({ ...column, items: [...column.items] }));
  const holder = (id: string): Column | undefined => next.find((column) => column.items.includes(id));
  for (const id of parts) {
    if (holder(id) !== undefined) continue;
    const home = defaults.find((items) => items.includes(id)) ?? [];
    const before = home.slice(0, home.indexOf(id)).findLast((item) => holder(item) !== undefined);
    const column = before === undefined ? undefined : holder(before);
    if (column !== undefined && before !== undefined) column.items.splice(column.items.indexOf(before) + 1, 0, id);
    else if (next.length === 0) next.push({ items: [id], width: null });
    else next.at(-1)?.items.push(id);
  }
  return next;
}

export function partsIntoLayout(layout: readonly (readonly string[])[], widths: readonly (number | null)[], on: readonly string[], partIds: readonly string[]): { layout: string[][]; widths: Array<number | null> } {
  const info = on.includes('info');
  const shows = (id: string): boolean => on.includes(id) || (info && !partIds.includes(id));
  const columns = withParts(columnsOf(layout, widths), partIds);
  const kept = columns.map((column) => ({ ...column, items: column.items.filter(shows) })).filter((column, index) => column.items.length > 0 || layout[index]?.length === 0);
  const next = kept.length > 0 ? kept : [{ items: [], width: null }];
  return { layout: next.map((column) => column.items), widths: next.every((column) => column.width === null) ? [] : next.map((column) => column.width) };
}
