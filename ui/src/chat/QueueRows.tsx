import { useState } from 'react';
import type { QueueRow } from '@harness/protocol';
import { resetTime } from '@harness/protocol/usage';
import { oneLine } from './format.ts';
import { CommandText, type MenuCommand } from '../SlashMenu.tsx';

export type QueueActions = { onEdit(uuid: string): void; onSendNow(uuid: string): void; onRemove(uuid: string): void; onMove(order: string[]): void };

export function QueueRows({ rows, waitsFor = null, commands = [], onEdit, onSendNow, onRemove, onMove }: { rows: readonly QueueRow[]; waitsFor?: number | null; commands?: readonly MenuCommand[] } & QueueActions) {
  const [dragged, setDragged] = useState<string | null>(null);
  if (rows.length === 0) return null;
  const drop = (target: string): void => {
    if (dragged === null || dragged === target) return;
    const ids = rows.map((row) => row.uuid);
    const order = ids.filter((uuid) => uuid !== dragged);
    order.splice(order.indexOf(target) + (ids.indexOf(dragged) < ids.indexOf(target) ? 1 : 0), 0, dragged);
    onMove(order);
    setDragged(null);
  };
  const action = 'rounded-[2px] px-[7px] font-mono text-[11px] text-muted hover:bg-hover hover:text-text';
  return (
    <section aria-label="Queue" className="flex flex-col gap-1.5">
      <p className="font-mono text-[11px] text-faint">Queue · Claude reads these after the tool calls that run now</p>
      {rows.map((row) => (
        <div
          key={row.uuid}
          data-testid="queue-row"
          onDragOver={(event) => event.preventDefault()}
          onDrop={() => drop(row.uuid)}
          className={`flex items-center gap-2 rounded-[3px] border border-dashed border-line2 px-2.5 py-1.5 text-muted ${dragged === row.uuid ? 'opacity-50' : ''}`}
        >
          <span draggable aria-label="Drag to change the order" onDragStart={() => setDragged(row.uuid)} onDragEnd={() => setDragged(null)} className="cursor-grab font-mono text-[12px] text-faint select-none">
            ⋮⋮
          </span>
          <span title={row.text} className="min-w-0 flex-1 truncate text-[13px]">
            <CommandText text={oneLine(row.text)} commands={commands} />
            {row.files !== undefined && <span data-testid="queue-files" className={`font-mono text-[11px] text-faint ${row.text.trim() === '' ? '' : 'ml-2'}`}>{row.files}</span>}
          </span>
          {waitsFor !== null && <span className="font-mono text-[11px] text-faint">{`waits for ${resetTime(waitsFor, Date.now())}`}</span>}
          <button type="button" onClick={() => onEdit(row.uuid)} className={action}>
            Edit
          </button>
          <button type="button" onClick={() => onSendNow(row.uuid)} className={action}>
            Send now
          </button>
          <button type="button" onClick={() => onRemove(row.uuid)} className={action}>
            Remove
          </button>
        </div>
      ))}
    </section>
  );
}
