import { touchFirst } from './compact/mode.ts';
import { storageOf } from './compact/nav.ts';

type Field = HTMLInputElement | HTMLTextAreaElement;
type Kept = { label: string; at: number; start: number; end: number };

const key = 'harness-caret';
const lookMs = 50;
const longestMs = 8000;
const textMs = 1000;
const presses = ['keydown', 'pointerdown'] as const;

const isField = (element: Element | null): element is Field => element instanceof HTMLTextAreaElement || (element instanceof HTMLInputElement && element.selectionStart !== null);
const nameOf = (field: Field): string => field.getAttribute('aria-label') ?? field.placeholder;
const fieldsOf = (label: string): Field[] => [...document.querySelectorAll('input, textarea')].filter((field): field is Field => isField(field) && nameOf(field) === label && field.checkVisibility?.() !== false);
const inOwnWindow = (): boolean => window.parent === window || document.hasFocus();

export function keepCaret(): void {
  const field = document.activeElement;
  const store = storageOf('sessionStorage');
  store?.removeItem(key);
  if (touchFirst() || !isField(field) || !inOwnWindow()) return;
  const label = nameOf(field);
  store?.setItem(key, JSON.stringify({ label, at: fieldsOf(label).indexOf(field), start: field.selectionStart ?? 0, end: field.selectionEnd ?? 0 } satisfies Kept));
}

export function giveCaretBack(): () => void {
  const store = storageOf('sessionStorage');
  const text = store?.getItem(key) ?? null;
  store?.removeItem(key);
  if (text === null) return () => {};
  const { label, at, start, end } = JSON.parse(text) as Kept;
  const began = Date.now();
  let foundAt: number | null = null;
  const stop = (): void => {
    clearInterval(timer);
    for (const kind of presses) window.removeEventListener(kind, stop, true);
  };
  const look = (): void => {
    const now = Date.now();
    const field = fieldsOf(label)[at];
    if (field === undefined || !inOwnWindow()) return void (now - began > longestMs && stop());
    foundAt ??= now;
    if (document.activeElement !== field) field.focus({ preventScroll: true });
    if (field.value.length < end && now - foundAt < textMs) return;
    field.setSelectionRange(Math.min(start, field.value.length), Math.min(end, field.value.length));
    stop();
  };
  const timer = setInterval(look, lookMs);
  for (const kind of presses) window.addEventListener(kind, stop, true);
  return stop;
}
