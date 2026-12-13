import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRoomAbove, zoomOf } from './float.ts';

export function ArgMenu({ name, rows, selected, onPick, onHover }: { name: string; rows: readonly string[]; selected: number; onPick(index: number): void; onHover(index: number): void }) {
  const list = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [mark, setMark] = useState<{ top: number; height: number } | null>(null);
  useRoomAbove(frame);
  useLayoutEffect(() => {
    const element = frame.current;
    const anchor = element?.offsetParent;
    if (element == null || !(anchor instanceof HTMLElement)) return;
    const selection = document.getSelection();
    const caret = selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0).getClientRects()[0] : undefined;
    const box = anchor.getBoundingClientRect();
    const room = box.width - element.getBoundingClientRect().width;
    const x = caret === undefined ? 0 : caret.left - box.left;
    element.style.left = `${Math.max(0, Math.min(x, room)) / zoomOf(element)}px`;
  });
  useLayoutEffect(() => {
    const row = list.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    const top = row?.offsetTop ?? 0;
    const height = row?.offsetHeight ?? 0;
    setMark((old) => (row == null ? null : old?.top === top && old.height === height ? old : { top, height }));
  }, [selected, rows]);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [selected, rows]);
  return (
    <div ref={frame} className="absolute bottom-full left-0 mb-1.5 flex max-h-72 min-w-40 flex-col overflow-hidden rounded-[3px] border border-line2 bg-raised shadow-(--shadow-float)">
      <div className="border-b border-line px-3 py-1 font-mono text-[11px] text-faint">{name}</div>
      <div ref={list} role="listbox" aria-label={name} className="relative min-h-0 overflow-y-auto py-1">
        {mark !== null && <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 bg-tint duration-180 ease-(--hover-ease)" style={{ height: mark.height, transform: `translateY(${mark.top}px)` }} />}
        {rows.map((row, index) => (
          <div
            key={row}
            role="option"
            aria-selected={index === selected}
            onMouseMove={() => index !== selected && onHover(index)}
            onMouseDown={(event) => {
              event.preventDefault();
              onPick(index);
            }}
            className={`relative cursor-pointer px-3 py-1 font-mono text-[12.5px] ${index === selected ? 'text-text' : 'text-muted'}`}
          >
            {row}
          </div>
        ))}
      </div>
    </div>
  );
}
