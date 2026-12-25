import { useLayoutEffect, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { fitForm } from './FitValue.tsx';

const slack = 1;

const loudModes: Readonly<Record<string, string>> = { plan: 'plan', bypassPermissions: 'bypass' };

export type RowLabel = { text: string; dot: boolean };

export const effortWord = (effort: string): string => (effort === 'default' ? 'default effort' : effort);

export function rowLabels(mode: string, model: string, effort: string): RowLabel[] {
  const loud = loudModes[mode];
  const both = effort === 'default' ? [] : [`${model} · ${effort}`];
  const texts = loud === undefined ? [...both, model] : [...both.map((text) => `${loud} · ${text}`), `${loud} · ${model}`, loud];
  return [...texts.flatMap((text) => [{ text, dot: false }, { text, dot: true }]), { text: '', dot: true }];
}

function roomOf(row: HTMLElement, line: HTMLElement, sizes: HTMLElement): number {
  const style = getComputedStyle(line);
  const gap = parseFloat(style.columnGap) || 0;
  let room = line.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0) - slack;
  for (const child of line.children) {
    if (child === row || child === sizes || !(child instanceof HTMLElement)) continue;
    const { display, flexGrow, minWidth } = getComputedStyle(child);
    if (display === 'none') continue;
    room -= gap + (flexGrow === '0' ? child.offsetWidth : parseFloat(minWidth) || 0);
  }
  return room;
}

export function useRowFit(row: RefObject<HTMLElement | null>, sizes: RefObject<HTMLElement | null>, forms: number): number {
  const [form, setForm] = useState(0);
  useLayoutEffect(() => {
    const own = row.current;
    const line = own?.parentElement;
    const copies = sizes.current;
    if (own === null || line == null || copies === null) return;
    const read = (): number | null => (line.clientWidth === 0 ? null : fitForm([...copies.children].map((copy) => (copy as HTMLElement).offsetWidth), roomOf(own, line, copies)));
    const first = read();
    if (first !== null) setForm(first);
    if (typeof ResizeObserver === 'undefined') return;
    const measure = (): void => {
      const next = read();
      if (next !== null) flushSync(() => setForm(next));
    };
    const widths = new ResizeObserver(measure);
    const buttons = (): Element[] => [...line.children].filter((child) => child.matches('button'));
    for (const target of [line, ...buttons(), ...copies.children]) widths.observe(target);
    const parts = new MutationObserver(() => {
      for (const button of buttons()) widths.observe(button);
      measure();
    });
    parts.observe(line, { childList: true });
    return () => {
      widths.disconnect();
      parts.disconnect();
    };
  }, [row, sizes, forms]);
  return Math.min(form, forms - 1);
}
