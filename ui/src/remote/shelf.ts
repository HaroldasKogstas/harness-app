import { z } from 'zod';

export type Shelf<T> = { read(): T[]; write(rows: readonly T[]): void };

export const noShelf: Shelf<never> = { read: () => [], write: () => {} };

export function shelfOf<T>(key: string, row: z.ZodType<T>, keeps: (row: T) => boolean): Shelf<T> {
  return {
    read() {
      try {
        return z.array(row).parse(JSON.parse(localStorage.getItem(key) ?? '[]'));
      } catch {
        return [];
      }
    },
    write(all) {
      try {
        const rows = all.filter(keeps);
        if (rows.length === 0) localStorage.removeItem(key);
        else localStorage.setItem(key, JSON.stringify(rows));
      } catch {}
    },
  };
}
