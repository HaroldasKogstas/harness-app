import type { ReactNode } from 'react';
import { Icon } from './icons.tsx';

export type ListNote = { text: string; undo?: () => void };

type Props = { count: number; note: ListNote | null; onArchive(): void; onDelete?: (() => void) | undefined; onMenu(at: { x: number; y: number }): void; onClear(): void; onNoteGone(): void };

export function ListBar({ count, note, onArchive, onDelete, onMenu, onClear, onNoteGone }: Props) {
  const action = (label: string, run: () => void, danger = false): ReactNode => (
    <button type="button" tabIndex={-1} onClick={run} className={`btn btn-plain h-7 px-2 hover:bg-hover ${danger ? 'text-red' : 'text-text'}`}>
      {label}
    </button>
  );
  const sign = (name: 'x' | 'dots', label: string, run: (at: { x: number; y: number }) => void): ReactNode => (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      title={label}
      onClick={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        run({ x: rect.left, y: rect.top });
      }}
      className="grid size-7 flex-none place-items-center rounded-[3px] text-muted hover:bg-hover hover:text-text"
    >
      <Icon name={name} className="size-3.5" />
    </button>
  );
  const bar =
    count > 1 ? (
      <>
        <span className="min-w-0 flex-1 truncate">{count} selected</span>
        {action('Archive', onArchive)}
        {onDelete !== undefined && action('Delete', onDelete, true)}
        {sign('dots', 'More for the selected Sessions', onMenu)}
        {sign('x', 'Clear the selection', onClear)}
      </>
    ) : note !== null ? (
      <>
        <span className="min-w-0 flex-1 truncate" title={note.text}>
          {note.text}
        </span>
        {note.undo !== undefined &&
          action('Undo', () => {
            note.undo?.();
            onNoteGone();
          })}
        {sign('x', 'Close', onNoteGone)}
      </>
    ) : null;
  return (
    <div className="pointer-events-none sticky bottom-0 z-20 -mt-2 h-0">
      {bar !== null && (
        <div role="status" data-testid="list-bar" onMouseDown={(event) => event.preventDefault()} className="pointer-events-auto absolute inset-x-0 bottom-1 flex h-9 items-center gap-0.5 rounded-[3px] border border-line2 bg-raised pr-1 pl-3 shadow-(--shadow-float)">
          {bar}
        </div>
      )}
    </div>
  );
}
