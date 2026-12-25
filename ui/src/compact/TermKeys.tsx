import { useEffect, useRef } from 'react';
import { Icon } from '../icons.tsx';

const repeatAfterMs = 400;

const repeatMs = 60;

export const controlOf = (data: string): string => (/^[a-z@[\\\]^_ ]$/i.test(data) ? String.fromCharCode(data.toUpperCase().charCodeAt(0) & 31) : data);

const arrows = [
  { letter: 'D', label: 'Left', turn: 'rotate-90' },
  { letter: 'A', label: 'Up', turn: 'rotate-180' },
  { letter: 'B', label: 'Down', turn: '' },
  { letter: 'C', label: 'Right', turn: '-rotate-90' },
];

export function TermKeys({ held, onHeld, onKey, onArrow }: { held: boolean; onHeld(held: boolean): void; onKey(data: string): void; onArrow(letter: string): void }) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stop = (): void => clearTimeout(timer.current);
  useEffect(() => () => clearTimeout(timer.current), []);
  const repeat = (letter: string, after: number): void => {
    timer.current = setTimeout(() => {
      onArrow(letter);
      repeat(letter, repeatMs);
    }, after);
  };
  return (
    <div role="toolbar" aria-label="Keys of the Terminal" onMouseDown={(event) => event.preventDefault()} onContextMenu={(event) => event.preventDefault()} className="term-keys">
      <button type="button" onClick={() => onKey('\x1b')}>
        Esc
      </button>
      <button type="button" onClick={() => onKey('\t')}>
        Tab
      </button>
      <button type="button" aria-pressed={held} onClick={() => onHeld(!held)}>
        Ctrl
      </button>
      <button type="button" aria-label="Ctrl+C" onClick={() => onKey('\x03')}>
        ^C
      </button>
      {arrows.map(({ letter, label, turn }) => (
        <button key={letter} type="button" aria-label={label} onPointerDown={() => repeat(letter, repeatAfterMs)} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onClick={() => onArrow(letter)}>
          <Icon name="down" className={`size-4 ${turn}`} />
        </button>
      ))}
    </div>
  );
}
