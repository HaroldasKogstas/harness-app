import { z } from 'zod';

export const ListSort = z.object({ by: z.string().min(1), direction: z.enum(['asc', 'desc']) });

export type ListSort = z.infer<typeof ListSort>;

export type SortValue = string | number | null;

const compareValues = (a: SortValue, b: SortValue): number => {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), undefined, { sensitivity: 'base', numeric: true });
};

export function sortRows<T>(rows: readonly T[], sort: ListSort | null, columns: Readonly<Record<string, (row: T) => SortValue>>): T[] {
  const value = sort === null ? undefined : columns[sort.by];
  if (sort === null || value === undefined) return [...rows];
  const sign = sort.direction === 'asc' ? 1 : -1;
  return [...rows].sort((left, right) => {
    const a = value(left);
    const b = value(right);
    if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
    return sign * compareValues(a, b);
  });
}
