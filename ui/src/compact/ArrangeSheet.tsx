import { useEffect, useRef, useState } from 'react';
import { leavesOf, type RailNode } from '@harness/protocol/rail-tree';
import type { ModuleSizeName } from '@harness/protocol/settings';
import { Dialog } from '../Dialog.tsx';
import { placeStatusLine, statusRowsOf, type Extensions } from '../extensions.tsx';
import { zoomOf } from '../float.ts';
import { Icon } from '../icons.tsx';
import { useSyncedState } from '../synced.ts';
import { fitRows, layoutWith, treeWith, type PanelOrder } from './arrange.ts';
import { usePhone } from './mode.ts';
import { scrollerOf, useRowDrag } from './useRowDrag.ts';
import './panel.css';

type Row = { id: string; title: string; on: boolean };

function rowsOf(order: readonly string[], known: ReadonlyArray<{ id: string; title: string }>): Row[] {
  const shown = order.flatMap((id) => known.find((item) => item.id === id) ?? []);
  return [...shown.map(({ id, title }) => ({ id, title, on: true })), ...known.filter((item) => !shown.includes(item)).map(({ id, title }) => ({ id, title, on: false }))];
}

function ArrangeList({ title, first, at, onChange }: { title: string; first: Row[]; at: string; onChange(order: string[], id: string): void }) {
  const [rows, setRows] = useState(first);
  const [found, setFound] = useState<string | null>(at);
  const list = useRef<HTMLDivElement>(null);
  const change = (next: Row[], id: string): void => {
    setRows(next);
    setFound(null);
    onChange(next.filter((row) => row.on).map((row) => row.id), id);
  };
  const move = (from: number, to: number): void => {
    const row = rows[from];
    if (row === undefined || to < 0 || to >= rows.length) return;
    change(rows.toSpliced(from, 1).toSpliced(to, 0, row), row.id);
  };
  const grab = useRowDrag(list, move);
  useEffect(() => {
    const row = list.current?.querySelector<HTMLElement>('[data-found]') ?? null;
    if (row === null) return;
    row.querySelector<HTMLElement>('.arrange-grip')?.focus({ preventScroll: true });
    let frame = 0;
    let tries = 20;
    const center = (): void => {
      const scroller = scrollerOf(row);
      if (scroller === null) {
        tries -= 1;
        if (tries > 0) frame = requestAnimationFrame(center);
        return;
      }
      const room = scroller.getBoundingClientRect();
      const place = row.getBoundingClientRect();
      scroller.scrollTop += (place.top + place.height / 2 - room.top - room.height / 2) / zoomOf(row);
    };
    frame = requestAnimationFrame(() => (frame = requestAnimationFrame(center)));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <section aria-label={title} className="arrange-group">
      <h3 className="arrange-title">{title}</h3>
      <div ref={list} role="list" className="arrange-list">
        {rows.map((row, index) => (
          <div key={row.id} role="listitem" data-arrange-row={row.id} data-off={!row.on || undefined} data-found={row.id === found || undefined} className="arrange-row">
            <button type="button" role="switch" aria-checked={row.on} aria-label={`Show ${row.title}`} onClick={() => change(rows.map((item) => (item.id === row.id ? { ...item, on: !item.on } : item)), row.id)} className="arrange-name">
              <span className="min-w-0 flex-1 truncate">{row.title}</span>
              <span aria-hidden="true" data-on={row.on || undefined} className="switch-mark" />
            </button>
            <button
              type="button"
              aria-label={`Move ${row.title}`}
              title="Drag it, or press Arrow Up and Arrow Down"
              data-own-touch
              onPointerDown={grab}
              onContextMenu={(event) => event.preventDefault()}
              onKeyDown={(event) => {
                const by = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
                if (by === 0) return;
                event.preventDefault();
                event.stopPropagation();
                const grip = event.currentTarget;
                move(index, index + by);
                requestAnimationFrame(() => {
                  grip.focus({ preventScroll: true });
                  grip.scrollIntoView({ block: 'nearest' });
                });
              }}
              className="arrange-grip"
            >
              <Icon name="grip" className="size-5" />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

export function ArrangeSheet({
  at,
  extensions,
  status,
  sizes,
  rows: savedRows,
  tree: savedTree,
  panel,
  first,
  onStatus,
  onRows,
  onTree,
  onClose,
}: {
  at: string;
  extensions: Extensions;
  status: string[];
  sizes: Readonly<Record<string, ModuleSizeName>>;
  rows: number;
  tree: RailNode | null;
  panel: string;
  first: PanelOrder | null;
  onStatus(next: string[]): void;
  onRows(next: number): void;
  onTree(next: RailNode | null): void;
  onClose(): void;
}) {
  const phone = usePhone();
  const [saved, setLayout] = useSyncedState(status, onStatus);
  const [rows, setRows] = useSyncedState(savedRows, onRows);
  const [tree, setTree] = useSyncedState(savedTree, onTree);
  const [before, setBefore] = useState<PanelOrder | null>(null);
  const [round, setRound] = useState(0);
  const layout = statusRowsOf(saved, extensions.modules, sizes, rows);
  const saveStatus = (order: string[], id: string): void => {
    setBefore(null);
    const next = fitRows(layoutWith(layout, order, id), rows, (ids, count) => placeStatusLine(ids, extensions.modules, sizes, count).placed.length);
    if (next.layout.join() !== layout.join()) setLayout(next.layout);
    if (next.rows !== rows) setRows(next.rows);
  };
  const saveTree = (order: string[], id: string): void => {
    setBefore(null);
    const next = treeWith(tree, order, id);
    if (JSON.stringify(next) !== JSON.stringify(tree)) setTree(next);
  };
  const reset = (): void => {
    const next = before ?? first;
    if (next === null) return;
    setBefore(before === null ? { status: saved, rows, tree } : null);
    setLayout(next.status);
    setRows(next.rows);
    setTree(next.tree);
    setRound(round + 1);
  };
  return (
    <Dialog title="Arrange" wide={phone} onClose={onClose}>
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 text-sm text-faint">Drag a handle to move a part. The switch shows or hides it.</p>
        {first !== null && (
          <button type="button" className="btn flex-none" title={before === null ? 'Take the order of the first start again' : 'Take your own order again'} onClick={reset}>
            {before === null ? 'Reset' : 'Undo reset'}
          </button>
        )}
      </div>
      <ArrangeList key={`status:${round}`} title="Status line" at={at} first={rowsOf(layout, extensions.modules.filter((module) => module.place === 'status-line'))} onChange={saveStatus} />
      <ArrangeList key={`panel:${round}`} title={panel} at={at} first={rowsOf(leavesOf(tree), [...extensions.railParts, ...extensions.modules.filter((module) => module.place === 'rail')])} onChange={saveTree} />
    </Dialog>
  );
}
