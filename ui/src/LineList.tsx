import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { LineListProps } from '@harness/extension-api';

const linesOf = (text: string): string[] => text.split('\n').map((line) => line.trim()).filter((line) => line !== '');

function numberedLines(text: string): { count: number; rows: { line: string; number: number | null }[] } {
  let count = 0;
  const rows = text.split('\n').map((line) => ({ line, number: line.trim() === '' ? null : ++count }));
  return { count, rows };
}

export function useTypedText(stored: string, matches: (text: string) => boolean) {
  const [text, setText] = useState(stored);
  const [typing, setTyping] = useState(false);
  const value = typing || matches(text) ? text : stored;
  return {
    value,
    onFocus: () => {
      setText(value);
      setTyping(true);
    },
    onBlur: () => setTyping(false),
    setText,
  };
}

export function LineList({ label, value, onChange }: LineListProps) {
  const { setText, ...typed } = useTypedText(value.join('\n'), (text) => JSON.stringify(linesOf(text)) === JSON.stringify(value));
  const area = useRef<HTMLTextAreaElement>(null);
  const sent = useRef(new Set<string>());
  const stored = JSON.stringify(value);
  useEffect(() => {
    if (sent.current.has(stored)) return;
    sent.current.clear();
    setText(value.join('\n'));
  }, [stored]);
  const [box, setBox] = useState({ top: 0, width: 0, height: 0 });
  const measure = (): void => {
    const element = area.current;
    if (element === null) return;
    const next = { top: element.scrollTop, width: element.clientWidth, height: element.clientHeight };
    setBox((current) => (current.top === next.top && current.width === next.width && current.height === next.height ? current : next));
  };
  useLayoutEffect(measure);
  useEffect(() => {
    if (area.current === null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(area.current);
    return () => observer.disconnect();
  }, []);
  const lines = numberedLines(typed.value);
  const gutter = `${String(Math.max(lines.count, 1)).length}ch`;
  return (
    <span className="flex max-w-[28rem]">
      <span className="relative flex min-w-0 flex-1" style={{ '--gutter': gutter } as CSSProperties}>
        <textarea
          ref={area}
          aria-label={label}
          spellCheck={false}
          className="numbered-area h-48 w-full resize-y rounded-[3px] border border-line2 bg-well py-1.5 pr-2.5 font-mono text-sm leading-[18px] text-text outline-none focus:border-acc-line"
          {...typed}
          onScroll={measure}
          onChange={(event) => {
            setText(event.target.value);
            sent.current.add(JSON.stringify(linesOf(event.target.value)));
            onChange(linesOf(event.target.value));
          }}
        />
        <div aria-hidden="true" className="numbered-lines font-mono text-sm leading-[18px]" style={{ width: box.width, height: box.height }}>
          <div style={{ transform: `translateY(${-box.top}px)` }}>
            {lines.rows.map(({ line, number }, index) => (
              <div key={index} data-number={number ?? undefined}>
                {line === '' ? ' ' : line}
              </div>
            ))}
          </div>
        </div>
      </span>
    </span>
  );
}
