import type { OpenQuestion } from '@harness/protocol/chat';
import { zoomOf } from '../float.ts';

const roomX = 6;
const roomY = 2;
const radius = 4;
const nextLine = 12;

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

function textRanges(root: Element): Range[] {
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if ((node.nodeValue ?? '').trim() === '') continue;
    const range = new Range();
    range.selectNodeContents(node);
    ranges.push(range);
  }
  return ranges;
}

export function askRanges(root: HTMLElement | null, ask: OpenQuestion): Range[] {
  const element = root?.querySelector(`[data-find="${CSS.escape(askMark(ask))}"]`) ?? null;
  if (element === null) return [];
  const ranges = ask.lines.flatMap((line) => rangeOf(element, line) ?? []);
  return ranges.length > 0 ? ranges : textRanges(element);
}

export function askPlace(scroller: HTMLElement | null, ask: OpenQuestion, margin: number): Pick<Element, 'getBoundingClientRect'> | null {
  const boxes = askRanges(scroller, ask).map((range) => range.getBoundingClientRect());
  if (scroller === null || boxes.length === 0) return null;
  const top = Math.min(...boxes.map((box) => box.top));
  const height = Math.max(...boxes.map((box) => box.bottom)) - top;
  const above = Math.max(margin * zoomOf(scroller), (scroller.getBoundingClientRect().height - height) / 2);
  return { getBoundingClientRect: () => new DOMRect(0, top - above, 0, height) };
}

type Line = { left: number; right: number; top: number; bottom: number };

function linesOf(ranges: readonly Range[], content: HTMLElement): Line[] {
  const box = content.getBoundingClientRect();
  const zoom = zoomOf(content);
  const lines: Line[] = [];
  for (const rect of ranges.flatMap((range) => [...range.getClientRects()]).filter((rect) => rect.width > 0)) {
    const part = { left: (rect.left - box.left) / zoom - roomX, right: (rect.right - box.left) / zoom + roomX, top: (rect.top - box.top) / zoom - roomY, bottom: (rect.bottom - box.top) / zoom + roomY };
    const line = lines.find((item) => Math.min(item.bottom, part.bottom) - Math.max(item.top, part.top) > (part.bottom - part.top) / 2);
    if (line === undefined) lines.push(part);
    else Object.assign(line, { left: Math.min(line.left, part.left), right: Math.max(line.right, part.right), top: Math.min(line.top, part.top), bottom: Math.max(line.bottom, part.bottom) });
  }
  return lines.toSorted((a, b) => a.top - b.top);
}

function blocksOf(lines: readonly Line[]): Line[][] {
  const blocks: Line[][] = [];
  for (const line of lines) {
    const block = blocks.at(-1);
    const last = block?.at(-1);
    if (block === undefined || last === undefined || line.top - last.bottom > nextLine || Math.min(line.right, last.right) - Math.max(line.left, last.left) < 4 * radius) blocks.push([{ ...line }]);
    else {
      const next = { ...line };
      last.bottom = next.top = (last.bottom + next.top) / 2;
      if (Math.abs(last.left - next.left) < 3 * radius) last.left = next.left = Math.min(last.left, next.left);
      if (Math.abs(last.right - next.right) < 3 * radius) last.right = next.right = Math.max(last.right, next.right);
      block.push(next);
    }
  }
  return blocks;
}

export const askOutlines = (content: HTMLElement, ask: OpenQuestion): string[] => blocksOf(linesOf(askRanges(content, ask), content)).map(outline);

function outline(block: readonly Line[]): string {
  const points = [...block.flatMap((line) => [[line.right, line.top], [line.right, line.bottom]]), ...block.toReversed().flatMap((line) => [[line.left, line.bottom], [line.left, line.top]])] as Array<[number, number]>;
  const beside = (index: number, step: number): [number, number] => points.at((index + step) % points.length) as [number, number];
  const corners = points.filter(([x], index) => beside(index, -1)[0] !== x || beside(index, 1)[0] !== x);
  const toward = ([x, y]: [number, number], [toX, toY]: [number, number]): string => {
    const length = Math.hypot(toX - x, toY - y);
    const part = Math.min(radius, length / 2) / (length || 1);
    return `${(x + (toX - x) * part).toFixed(2)} ${(y + (toY - y) * part).toFixed(2)}`;
  };
  return `${corners.map((corner, index) => `${index === 0 ? 'M' : 'L'}${toward(corner, corners.at(index - 1) as [number, number])}Q${corner.join(' ')} ${toward(corner, corners[(index + 1) % corners.length] as [number, number])}`).join('')}Z`;
}
