import { Component, createRef, type ReactNode } from 'react';

const shiftMs = 220;
const easing = 'cubic-bezier(.2,.7,.2,1)';
const numbers = /\d+(?:,\d{3})*(?:\.\d+)?/g;

type Leaf = { node: Node; rect: DOMRect; text?: string; look?: Partial<CSSStyleDeclaration>; copy?: HTMLCanvasElement; drawing?: string };

type Picture = { leaves: Map<string, Leaf>; frame: DOMRect };

const counts = new WeakMap<Text, { target: string; written: string; animation: Animation }>();

const moving = (): boolean => typeof Element.prototype.animate === 'function' && typeof matchMedia === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches;

function walk(root: Node, visit: (node: Node, path: string) => void, path = ''): void {
  root.childNodes.forEach((child, index) => {
    const at = `${path}/${index}`;
    visit(child, at);
    if (child instanceof HTMLElement && !(child instanceof HTMLCanvasElement)) walk(child, visit, at);
  });
}

const boxLeaf = (node: Node): node is HTMLElement => node instanceof HTMLElement && node.childNodes.length === 0 && !['CANVAS', 'IMG', 'INPUT', 'TEXTAREA', 'BR'].includes(node.tagName);

function textRect(node: Text): DOMRect {
  const range = document.createRange();
  range.selectNodeContents(node);
  return range.getBoundingClientRect();
}

function capture(root: HTMLElement, still: boolean): Picture | null {
  const section = root.parentElement;
  if (section === null) return null;
  const leaves = new Map<string, Leaf>();
  if (still) return { leaves, frame: section.getBoundingClientRect() };
  walk(root, (node, path) => {
    if (node instanceof Text) {
      counts.get(node)?.animation.cancel();
      const rect = textRect(node);
      if (node.data.trim() === '' || rect.width === 0) return;
      const style = node.parentElement === null ? null : getComputedStyle(node.parentElement);
      leaves.set(path, { node, rect, text: node.data, look: style === null ? {} : { font: style.font, color: style.color, letterSpacing: style.letterSpacing, textTransform: style.textTransform } });
    } else if (node instanceof HTMLCanvasElement) {
      const rect = node.getBoundingClientRect();
      if (rect.width === 0 || node.width === 0 || node.height === 0) return;
      const copy = document.createElement('canvas');
      copy.width = node.width;
      copy.height = node.height;
      copy.getContext('2d')?.drawImage(node, 0, 0);
      leaves.set(path, { node, rect, copy });
    } else if (node instanceof SVGSVGElement) {
      leaves.set(path, { node, rect: node.getBoundingClientRect(), drawing: node.outerHTML });
    } else if (boxLeaf(node)) {
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) leaves.set(path, { node, rect });
    }
  });
  return { leaves, frame: section.getBoundingClientRect() };
}

function format(from: string, to: string, part: number): string {
  const value = (text: string): number => Number(text.replace(/,/g, ''));
  const decimals = to.split('.')[1]?.length ?? 0;
  const shown = value(from) + (value(to) - value(from)) * part;
  const text = to.includes(',') ? shown.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : shown.toFixed(decimals);
  const whole = to.split('.')[0] ?? '';
  return whole.length > 1 && whole.startsWith('0') ? text.padStart(whole.length + (decimals > 0 ? decimals + 1 : 0), '0') : text;
}

export function between(from: string, to: string, part: number): string | null {
  const starts = from.match(numbers) ?? [];
  const ends = to.match(numbers) ?? [];
  if (ends.length === 0 || from.replace(numbers, '#') !== to.replace(numbers, '#')) return null;
  if (part >= 1) return to;
  const eased = 1 - (1 - part) ** 3;
  return to
    .split(numbers)
    .map((piece, index) => piece + (index < ends.length ? format(starts[index] ?? '0', ends[index] ?? '0', eased) : ''))
    .join('');
}

function count(node: Text, from: string, to: string): void {
  const parent = node.parentElement;
  if (parent === null) return;
  const animation = parent.animate([], { duration: shiftMs });
  const entry = { target: to, written: node.data, animation };
  counts.set(node, entry);
  const step = (): void => {
    if (node.data !== entry.written || animation.playState === 'idle') return;
    const time = animation.playState === 'finished' ? 1 : Math.min(1, Number(animation.currentTime ?? 0) / shiftMs);
    const text = between(from, to, time) ?? to;
    node.data = text;
    entry.written = text;
    if (time < 1) requestAnimationFrame(step);
    else counts.delete(node);
  };
  step();
}

function fadeOut(section: HTMLElement, ghost: HTMLElement, leaf: Leaf, origin: DOMRect, scale: number): void {
  Object.assign(ghost.style, { position: 'absolute', left: `${(leaf.rect.left - origin.left) / scale}px`, top: `${(leaf.rect.top - origin.top) / scale}px`, width: `${leaf.rect.width / scale}px`, height: `${leaf.rect.height / scale}px`, pointerEvents: 'none' });
  ghost.dataset.ghost = '';
  ghost.setAttribute('aria-hidden', 'true');
  section.append(ghost);
  const done = (): void => ghost.remove();
  ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: shiftMs, easing: 'ease-out', fill: 'forwards' }).finished.then(done, done);
}

const changes: Array<() => void> = [];

function afterReads(change: () => void): void {
  if (changes.push(change) > 1) return;
  queueMicrotask(() => {
    for (const run of changes.splice(0)) run();
  });
}

function play(before: Picture, root: HTMLElement, still: boolean, moves: boolean): void {
  const section = root.parentElement;
  if (section === null) return;
  const frame = section.getBoundingClientRect();
  const scale = section.offsetWidth > 0 ? frame.width / section.offsetWidth : 1;
  const rise = before.frame.top - frame.top;
  if (moves && Math.abs(rise) >= 1) afterReads(() => section.animate([{ transform: `translateY(${rise / scale}px)` }, { transform: 'none' }], { duration: shiftMs, easing }));
  if (still) return;
  const faded = new Set<Element>();
  const fadeIn = (element: Element | null): void => {
    if (element === null || faded.has(element)) return;
    faded.add(element);
    afterReads(() => element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: shiftMs, easing: 'ease-out' }));
  };
  const ghostText = (leaf: Leaf): void => {
    const ghost = document.createElement('span');
    ghost.dataset.text = leaf.text ?? '';
    Object.assign(ghost.style, leaf.look, { whiteSpace: 'pre', overflow: 'hidden', lineHeight: `${leaf.rect.height / scale}px` });
    afterReads(() => fadeOut(section, ghost, leaf, before.frame, scale));
  };
  const seen = new Set<string>();
  walk(root, (node, path) => {
    const old = before.leaves.get(path);
    if (node instanceof Text) {
      const counting = counts.get(node);
      const text = counting !== undefined && node.data === counting.written ? counting.target : node.data;
      if (text.trim() === '') return;
      seen.add(path);
      if (old?.text === undefined) return fadeIn(node.parentElement);
      if (old.text === text) {
        if (node.data !== text) afterReads(() => (node.data = text));
        return;
      }
      const from = old.text;
      if (between(from, text, 0) !== null) return afterReads(() => count(node, from, text));
      ghostText(old);
      fadeIn(node.parentElement);
    } else if (node instanceof HTMLCanvasElement) {
      seen.add(path);
      const copy = old?.copy;
      if (old !== undefined && copy !== undefined) afterReads(() => fadeOut(section, copy, old, before.frame, scale));
      else fadeIn(node);
    } else if (node instanceof SVGSVGElement) {
      if (old?.drawing !== node.outerHTML) fadeIn(node);
    } else if (boxLeaf(node) && old !== undefined && old.text === undefined && old.copy === undefined && old.drawing === undefined) {
      const rect = node.getBoundingClientRect();
      const wide = Math.abs(old.rect.width - rect.width) > 0.5;
      const high = Math.abs(old.rect.height - rect.height) > 0.5;
      if (wide && !high && rect.width > 0) afterReads(() => node.animate([{ transform: `scaleX(${old.rect.width / rect.width})`, transformOrigin: 'left center' }, { transform: 'none', transformOrigin: 'left center' }], { duration: shiftMs, easing }));
      else if (high && !wide && rect.height > 0) afterReads(() => node.animate([{ transform: `scaleY(${old.rect.height / rect.height})`, transformOrigin: 'center bottom' }, { transform: 'none', transformOrigin: 'center bottom' }], { duration: shiftMs, easing }));
    }
  });
  for (const [path, leaf] of before.leaves) if (leaf.text !== undefined && !seen.has(path)) ghostText(leaf);
}

export class Shift extends Component<{ session: string | null; still: boolean; moves?: boolean; children: ReactNode }> {
  private box = createRef<HTMLDivElement>();

  getSnapshotBeforeUpdate(previous: { session: string | null }): Picture | null {
    const root = this.box.current;
    return previous.session !== this.props.session && root !== null && moving() ? capture(root, this.props.still) : null;
  }

  componentDidUpdate(_props: unknown, _state: unknown, picture: Picture | null): void {
    if (picture !== null && this.box.current !== null) play(picture, this.box.current, this.props.still, this.props.moves !== false);
  }

  render(): ReactNode {
    return (
      <div ref={this.box} className="contents">
        {this.props.children}
      </div>
    );
  }
}
