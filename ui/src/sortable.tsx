import { createContext, useContext, type ReactNode } from 'react';
import type { ListSort } from '@harness/protocol/list-sort';
import { Select } from './controls.tsx';

export type ListSorts = { sorts: Readonly<Record<string, ListSort>>; set(list: string, sort: ListSort): void };

export const ListSortsContext = createContext<ListSorts>({ sorts: {}, set: () => {} });

export function useListSort(list: string): ListSort | null {
  return useContext(ListSortsContext).sorts[list] ?? null;
}

export type SortHeaderProps = { list: string; column: string; first?: ListSort['direction']; className?: string; children: ReactNode };

export function SortHeader({ list, column, first = 'asc', className, children }: SortHeaderProps) {
  const { sorts, set } = useContext(ListSortsContext);
  const sort = sorts[list];
  const direction = sort?.by === column ? sort.direction : null;
  const next = direction === null ? first : direction === 'asc' ? 'desc' : 'asc';
  return (
    <th scope="col" className={className} aria-sort={direction === null ? undefined : direction === 'asc' ? 'ascending' : 'descending'}>
      <button type="button" className="inline-flex items-center gap-1 font-[inherit] hover:text-text" onClick={() => set(list, { by: column, direction: next })}>
        {children}
        {direction === null ? null : <span aria-hidden="true">{direction === 'asc' ? '↑' : '↓'}</span>}
      </button>
    </th>
  );
}

export type SortMenuProps = { list: string; own: ListSort; columns: ReadonlyArray<{ id: string; name: string; first?: ListSort['direction'] }>; className?: string };

export function SortMenu({ list, own, columns, className = '' }: SortMenuProps) {
  const { sorts, set } = useContext(ListSortsContext);
  const sort = sorts[list] ?? own;
  const name = columns.find((column) => column.id === sort.by)?.name ?? '';
  return (
    <span className={`inline-flex items-center gap-1 ${className}`}>
      <Select
        label="Sort"
        value={sort.by}
        shown={`Sort: ${name}`}
        options={columns.map((column) => ({ value: column.id, label: column.name }))}
        onChange={(by) => set(list, { by, direction: columns.find((column) => column.id === by)?.first ?? 'asc' })}
      />
      <button type="button" aria-label={sort.direction === 'asc' ? 'Ascending, click to invert' : 'Descending, click to invert'} title="Invert the order" className="btn btn-plain h-7 px-1.5" onClick={() => set(list, { by: sort.by, direction: sort.direction === 'asc' ? 'desc' : 'asc' })}>
        {sort.direction === 'asc' ? '↑' : '↓'}
      </button>
    </span>
  );
}
