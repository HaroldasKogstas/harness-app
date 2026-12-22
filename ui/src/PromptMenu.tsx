import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useRoomAbove } from './float.ts';

type PromptMenuProps = {
  label: string;
  keys: readonly string[];
  selected: number;
  soft: boolean;
  row(index: number): ReactNode;
  onPick(index: number): void;
  onHover(index: number): void;
  onContext?(index: number, at: { x: number; y: number }): void;
  head?: ReactNode;
  footer?: ReactNode;
  fit?(frame: HTMLElement): void;
  className?: string;
};

export function PromptMenu({ label, keys, selected, soft, row, onPick, onHover, onContext, head, footer, fit, className = 'right-0 left-0' }: PromptMenuProps) {
  const list = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const hovered = useRef(-1);
  const [mark, setMark] = useState<{ top: number; height: number } | null>(null);
  const key = keys.join('\n');
  useLayoutEffect(() => {
    if (frame.current !== null) fit?.(frame.current);
  });
  useRoomAbove(frame);
  useLayoutEffect(() => {
    const item = list.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    const top = item?.offsetTop ?? 0;
    const height = item?.offsetHeight ?? 0;
    setMark((old) => (item == null ? null : old?.top === top && old.height === height ? old : { top, height }));
  }, [selected, key]);
  useEffect(() => {
    if (hovered.current !== selected) list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
    hovered.current = -1;
  }, [selected, key]);
  return (
    <div ref={frame} className={`absolute bottom-full z-20 mb-1.5 flex max-h-72 flex-col overflow-hidden rounded-[3px] border border-line2 bg-raised shadow-(--shadow-float) ${className}`}>
      {head !== undefined && <div className="flex-none border-b border-line px-3 py-1 font-mono text-[11px] text-faint">{head}</div>}
      <div ref={list} role="listbox" aria-label={label} className="relative min-h-0 overflow-x-hidden overflow-y-auto py-1">
        {mark !== null && <div aria-hidden="true" data-soft={soft || undefined} className={`pointer-events-none absolute inset-x-0 top-0 duration-180 ease-(--hover-ease) ${soft ? 'shadow-[inset_0_0_0_1px_var(--line2)]' : 'bg-tint'}`} style={{ height: mark.height, transform: `translateY(${mark.top}px)` }} />}
        {keys.map((item, index) => (
          <div
            key={item}
            role="option"
            aria-selected={index === selected}
            onMouseMove={() => {
              if (index === selected && !soft) return;
              hovered.current = index;
              onHover(index);
            }}
            onMouseDown={(event) => {
              event.preventDefault();
              if (event.button === 0) onPick(index);
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              onContext?.(index, { x: event.clientX, y: event.clientY });
            }}
            className={`group relative flex cursor-pointer items-baseline gap-2 px-3 py-1 text-[13px] ${index !== selected ? 'text-muted' : soft ? "text-muted after:ml-auto after:flex-none after:pl-2 after:font-mono after:text-[11px] after:text-faint after:content-['Tab']" : 'text-text'}`}
          >
            {row(index)}
          </div>
        ))}
      </div>
      {footer !== undefined && <div className="flex-none border-t border-line px-3 py-1.5 text-[12px] text-faint">{footer}</div>}
    </div>
  );
}
