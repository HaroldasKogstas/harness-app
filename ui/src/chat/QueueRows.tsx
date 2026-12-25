import { useRef, useState, type DragEvent, type MouseEvent } from 'react';
import { resetTime } from '@harness/protocol/usage';
import { oneLine } from './format.ts';
import type { GoingRow } from './sends.ts';
import { CommandText, type MenuCommand } from '../SlashMenu.tsx';
import { QueueSheet } from '../compact/ChatParts.tsx';
import { usePhone } from '../compact/mode.ts';

export type QueueActions = { onEdit(uuid: string): void; onSendNow(uuid: string): void; onRemove(uuid: string): void; onMove(order: string[]): void };

const first = (run: () => void) => (event: MouseEvent): void => {
  if (event.detail < 2) run();
};

const swapped = (order: string[], at: number): string[] => [...order.slice(0, at), ...order.slice(at, at + 2).reverse(), ...order.slice(at + 2)];

export function QueueRows({ rows: all, waitsFor = null, commands = [], onEdit, onSendNow, onRemove, onMove }: { rows: readonly GoingRow[]; waitsFor?: number | null; commands?: readonly MenuCommand[] } & QueueActions) {
  const [dragged, setDragged] = useState<string | null>(null);
  const [place, setPlace] = useState<number | null>(null);
  const list = useRef<HTMLElement>(null);
  const phone = usePhone();
  if (all.length === 0) return null;
  const rows = all.filter((row) => row.sending !== true);
  const ids = rows.map((row) => row.uuid);
  const held = dragged !== null && ids.includes(dragged) ? dragged : null;
  const moved = (to: number): string[] | null => {
    if (held === null) return null;
    const order = [...ids.slice(0, to).filter((uuid) => uuid !== held), held, ...ids.slice(to).filter((uuid) => uuid !== held)];
    return order.every((uuid, at) => uuid === ids[at]) ? null : order;
  };
  const placeAt = (event: DragEvent): number =>
    [...(list.current?.querySelectorAll('[data-queued]') ?? [])].filter((row) => {
      const { top, height } = row.getBoundingClientRect();
      return top + height / 2 < event.clientY;
    }).length;
  const over = (event: DragEvent): void => {
    if (held === null) return;
    event.preventDefault();
    const to = placeAt(event);
    setPlace(moved(to) === null ? null : to);
  };
  const drop = (event: DragEvent): void => {
    const order = moved(placeAt(event));
    if (held !== null) event.preventDefault();
    setDragged(null);
    setPlace(null);
    if (order !== null) onMove(order);
  };
  const action = 'rounded-[2px] px-[7px] font-mono text-xs text-muted hover:bg-hover hover:text-text';
  return (
    <section
      ref={list}
      aria-label="Queue"
      onDragOver={over}
      onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setPlace(null)}
      onDrop={drop}
      className="flex flex-col gap-1.5"
    >
      <p className="queue-head w-fit font-mono text-xs text-faint">{waitsFor !== null ? 'Queue · goes out at the reset' : phone ? 'Queue · read after this tool call' : 'Queue · Claude reads these after the tool calls that run now'}</p>
      {all.map((row) => {
        if (row.sending === true)
          return (
            <div key={row.uuid} data-testid="queue-row" className={phone ? 'queue-line' : 'flex items-center gap-2 rounded-[3px] border border-dashed border-line2 bg-field px-2.5 py-1.5 text-base text-muted'}>
              <span className="min-w-0 flex-1 truncate">
                <CommandText text={oneLine(row.text)} commands={commands} />
                {row.files !== undefined && <span className="ml-2 text-xs text-faint">{row.files}</span>}
              </span>
              <span className="flex-none pr-2 text-xs text-faint">Sending…</span>
            </div>
          );
        const index = rows.indexOf(row);
        if (phone)
          return (
            <div key={row.uuid} data-testid="queue-row" className="queue-line">
              <span className="min-w-0 flex-1 truncate">
                <CommandText text={oneLine(row.text)} commands={commands} />
                {row.files !== undefined && <span className="ml-2 text-xs text-faint">{row.files}</span>}
              </span>
              {waitsFor !== null && <span className="flex-none text-xs text-faint">{`waits for ${resetTime(waitsFor, Date.now())}`}</span>}
              <QueueSheet
                text={oneLine(row.text)}
                onEdit={() => onEdit(row.uuid)}
                onSendNow={() => onSendNow(row.uuid)}
                onRemove={() => onRemove(row.uuid)}
                onUp={index === 0 ? undefined : () => onMove(swapped(rows.map((item) => item.uuid), index - 1))}
                onDown={index === rows.length - 1 ? undefined : () => onMove(swapped(rows.map((item) => item.uuid), index))}
              />
            </div>
          );
        return (
          <div
            key={row.uuid}
            data-testid="queue-row"
            data-queued=""
            onMouseDown={(event) => event.target instanceof HTMLButtonElement && event.preventDefault()}
            className={`relative flex items-center gap-2 rounded-[3px] border border-dashed border-line2 bg-field py-1.5 pr-2.5 pl-1 text-muted ${dragged === row.uuid ? 'opacity-50' : ''}`}
          >
            {held !== null && (place === index || (place === rows.length && index === rows.length - 1)) && <span data-testid="drop-line" className={`pointer-events-none absolute inset-x-0 h-0.5 bg-acc ${place === index ? '-top-1' : '-bottom-1'}`} />}
            <span
              draggable
              aria-label="Drag to change the order"
              title="Drag to change the order"
              onDragStart={() => setDragged(row.uuid)}
              onDragEnd={() => {
                setDragged(null);
                setPlace(null);
              }}
              className="-my-1 -mr-1.5 flex size-6 flex-none cursor-grab items-center justify-center font-mono text-sm text-faint select-none hover:text-text"
            >
              ⋮⋮
            </span>
            <span title={row.text} className="min-w-0 flex-1 truncate text-base">
              <CommandText text={oneLine(row.text)} commands={commands} />
              {row.files !== undefined && <span data-testid="queue-files" className={`font-mono text-xs text-faint ${row.text.trim() === '' ? '' : 'ml-2'}`}>{row.files}</span>}
            </span>
            {waitsFor !== null && <span className="font-mono text-xs text-faint">{`waits for ${resetTime(waitsFor, Date.now())}`}</span>}
            <button type="button" onClick={first(() => onEdit(row.uuid))} className={action}>
              Edit
            </button>
            <button type="button" onClick={first(() => onSendNow(row.uuid))} className={action}>
              Send now
            </button>
            <button type="button" onClick={first(() => onRemove(row.uuid))} className={action}>
              Remove
            </button>
          </div>
        );
      })}
    </section>
  );
}
