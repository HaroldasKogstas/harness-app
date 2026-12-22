import { zoomOf } from './float.ts';
import { PromptMenu } from './PromptMenu.tsx';

const gap = 6;

function placeAt(frame: HTMLElement, word: DOMRect | null): void {
  const anchor = frame.offsetParent;
  if (!(anchor instanceof HTMLElement) || word === null) return;
  const zoom = zoomOf(frame);
  const box = anchor.getBoundingClientRect();
  const room = box.width - frame.getBoundingClientRect().width;
  const down = Math.max(0, Math.min(word.top, box.bottom) - box.top);
  frame.style.left = `${Math.max(0, Math.min(word.left - box.left, room)) / zoom}px`;
  frame.style.marginBottom = `${gap - down / zoom}px`;
}

export function ArgMenu({ name, rows, selected, soft, word, onPick, onHover }: { name: string; rows: readonly string[]; selected: number; soft: boolean; word(): DOMRect | null; onPick(index: number): void; onHover(index: number): void }) {
  return (
    <PromptMenu
      fit={(frame) => placeAt(frame, word())}
      label={name}
      head={name}
      keys={rows}
      selected={selected}
      soft={soft}
      onPick={onPick}
      onHover={onHover}
      row={(index) => <span className="font-mono text-[12.5px]">{rows[index]}</span>}
      className="left-0 min-w-40"
    />
  );
}
