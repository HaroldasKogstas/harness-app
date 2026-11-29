import { defaultRailLayout, railColumnLimit } from '@harness/protocol/settings';

export type Column = { items: string[]; width: number | null };

export type DropPlace = { column: number; before: string | null } | { fresh: number };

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

export function placeElement(columns: readonly Column[], id: string, place: DropPlace): Column[] {
  const rest = columns.map((column) => ({ ...column, items: column.items.filter((item) => item !== id) }));
  if ('fresh' in place) return [...rest.slice(0, place.fresh), { items: [id], width: null }, ...rest.slice(place.fresh)];
  return rest.map((column, index) => {
    if (index !== place.column) return column;
    const at = place.before === null ? -1 : column.items.indexOf(place.before);
    return { ...column, items: at < 0 ? [...column.items, id] : [...column.items.slice(0, at), id, ...column.items.slice(at)] };
  });
}

export function moveElement(columns: readonly Column[], id: string, place: DropPlace): Column[] {
  const from = columns.findIndex((column) => column.items.includes(id));
  const source = 'fresh' in place && place.fresh <= from ? from + 1 : from;
  return placeElement(columns, id, place).filter((column, index) => index !== source || column.items.length > 0);
}

export function removeElement(columns: readonly Column[], id: string): Column[] {
  const next = columns.map((column) => ({ ...column, items: column.items.filter((item) => item !== id) }));
  return next.filter((column, index) => column.items.length > 0 || columns[index]?.items.includes(id) !== true || next.length === 1);
}

export const addColumn = (columns: readonly Column[]): Column[] => (columns.length >= railColumnLimit ? [...columns] : [...columns, { items: [], width: null }]);

export function removeColumn(columns: readonly Column[], index: number): Column[] {
  const gone = columns[index];
  const into = index > 0 ? index - 1 : index + 1;
  if (gone === undefined || columns[into] === undefined) return [...columns];
  return columns.flatMap((column, at) => (at === index ? [] : at === into ? [{ ...column, items: into < index ? [...column.items, ...gone.items] : [...gone.items, ...column.items] }] : [column]));
}

export function resizePair(columns: readonly Column[], left: number, right: number, share: number | null): Column[] {
  const total = (columns[left]?.width ?? 1) + (columns[right]?.width ?? 1);
  const part = share === null ? total / 2 : total * Math.min(1, Math.max(0, share));
  return columns.map((column, index) => (index === left ? { ...column, width: part } : index === right ? { ...column, width: total - part } : column));
}
