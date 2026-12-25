import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import type { MenuEntry, SortMenuProps } from '@harness/extension-api';
import type { ListSort } from '@harness/protocol/list-sort';
import { usePhone } from './compact/mode.ts';
import { Select } from './controls.tsx';
import { Icon } from './icons.tsx';
import { entryItem, SessionMenu } from './SessionMenu.tsx';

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
      <button type="button" className="sort-head reach hover:text-text" onClick={() => set(list, { by: column, direction: next })}>
        {children}
        <span aria-hidden="true" className="sort-arrow">
          {direction === null ? null : direction === 'asc' ? '↑' : '↓'}
        </span>
      </button>
    </th>
  );
}

const plainWays = ['Ascending', 'Descending'] as const;

export function useSortEntries({ list, own, columns }: SortMenuProps): MenuEntry[][] {
  const { sorts, set } = useContext(ListSortsContext);
  const sort = sorts[list] ?? own;
  const picked = columns.find((column) => column.id === sort.by);
  const ways = (['asc', 'desc'] as const).map((direction, index): MenuEntry => ({ id: `way-${direction}`, label: (picked?.ways ?? plainWays)[index] as string, checked: sort.direction === direction, run: () => set(list, { by: sort.by, direction }) }));
  return [columns.map((column) => ({ id: `by-${column.id}`, label: column.name, checked: column.id === sort.by, run: () => column.id !== sort.by && set(list, { by: column.id, direction: column.first ?? 'asc' }) })), picked?.first === 'desc' ? ways.toReversed() : ways];
}

function SortButton(props: SortMenuProps) {
  const { sorts } = useContext(ListSortsContext);
  const sort = sorts[props.list] ?? props.own;
  const groups = useSortEntries(props);
  const button = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => setAt(null), []);
  const name = props.columns.find((column) => column.id === sort.by)?.name ?? '';
  return (
    <span className={`inline-flex ${props.className ?? ''}`}>
      <button
        ref={button}
        type="button"
        aria-label={`Sort: ${name}`}
        aria-haspopup="menu"
        aria-expanded={at !== null}
        title={`Sort: ${name}`}
        onClick={() => {
          const box = button.current?.getBoundingClientRect();
          setAt(at === null && box !== undefined ? { x: box.left, y: box.bottom + 4 } : null);
        }}
        className="btn btn-secondary h-7 w-7 px-0 text-muted"
      >
        <Icon name="sort" />
      </button>
      {at !== null && <SessionMenu label="Sort" at={at} onClose={close} groups={groups.map((group) => group.map(entryItem))} />}
    </span>
  );
}

export function SortMenu({ icon = false, ...props }: SortMenuProps) {
  return icon ? <SortButton {...props} /> : <SortSelect {...props} />;
}

function SortSelect({ list, own, columns, className = '' }: SortMenuProps) {
  const { sorts, set } = useContext(ListSortsContext);
  const sort = sorts[list] ?? own;
  const name = columns.find((column) => column.id === sort.by)?.name ?? '';
  const phone = usePhone();
  return (
    <span className={`inline-flex items-center gap-1 ${className}`}>
      <Select
        label="Sort"
        value={sort.by}
        shown={phone ? name : `Sort: ${name}`}
        options={columns.map((column) => ({ value: column.id, label: column.name }))}
        onChange={(by) => set(list, { by, direction: columns.find((column) => column.id === by)?.first ?? 'asc' })}
      />
      <button type="button" aria-label={sort.direction === 'asc' ? 'Ascending, click to invert' : 'Descending, click to invert'} title="Invert the order" className="btn btn-plain h-7 px-1.5" onClick={() => set(list, { by: sort.by, direction: sort.direction === 'asc' ? 'desc' : 'asc' })}>
        {sort.direction === 'asc' ? '↑' : '↓'}
      </button>
    </span>
  );
}
