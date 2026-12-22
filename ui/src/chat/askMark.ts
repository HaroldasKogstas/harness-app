import { useLayoutEffect, type RefObject } from 'react';
import type { OpenQuestion } from '@harness/protocol/chat';

const highlight = 'open-question';

const letter = /[\p{L}\p{N}]/u;

export const askMark = (ask: OpenQuestion): string => (ask.target.startsWith('reply:') ? `reply-${ask.target.slice('reply:'.length)}` : ask.target.slice('item:'.length));

function rangeOf(root: Element, text: string): Range | null {
  const wanted = [...text.toLowerCase()].filter((char) => letter.test(char)).join('');
  if (wanted === '') return null;
  const places: Array<{ node: Node; offset: number }> = [];
  let found = '';
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const value = node.nodeValue ?? '';
    for (let offset = 0; offset < value.length; offset++) {
      const char = value.charAt(offset).toLowerCase();
      if (char.length !== 1 || !letter.test(char)) continue;
      found += char;
      places.push({ node, offset });
    }
  }
  const at = found.lastIndexOf(wanted);
  const from = places[at];
  const to = places[at + wanted.length - 1];
  if (at < 0 || from === undefined || to === undefined) return null;
  const value = to.node.nodeValue ?? '';
  let end = to.offset + 1;
  while (end < value.length && !/\s/.test(value.charAt(end))) end++;
  const range = new Range();
  range.setStart(from.node, from.offset);
  range.setEnd(to.node, end);
  return range;
}

export function askRanges(root: HTMLElement | null, ask: OpenQuestion): Range[] {
  const element = root?.querySelector(`[data-find="${CSS.escape(askMark(ask))}"]`) ?? null;
  if (element === null) return [];
  const ranges = ask.lines.flatMap((line) => rangeOf(element, line) ?? []);
  if (ranges.length > 0) return ranges;
  const whole = new Range();
  whole.selectNodeContents(element);
  return [whole];
}

export function useAskMark(scroller: RefObject<HTMLElement | null>, ask: OpenQuestion | null, rendered: unknown): void {
  useLayoutEffect(() => {
    if (ask === null || typeof Highlight === 'undefined') return;
    const ranges = askRanges(scroller.current, ask);
    if (ranges.length > 0) CSS.highlights.set(highlight, new Highlight(...ranges));
    return () => void CSS.highlights.delete(highlight);
  }, [scroller, ask, rendered]);
}
