import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import type { CheckProps, DateFieldProps, RangeProps, SelectProps, SelectValue } from '@harness/extension-api';
import { Icon } from './icons.tsx';
import { useOpenToRoom } from './float.ts';
import { usePopup } from './popups.ts';

const typeAheadMs = 1000;

const modifierKeys = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'AltGraph']);

export function typeAheadIndex(labels: readonly string[], typed: string, from: number, usable: (index: number) => boolean = () => true): number {
  const text = typed.toLowerCase();
  const same = [...text].every((letter) => letter === text[0]);
  const needle = same ? text.slice(0, 1) : text;
  const start = same ? from + 1 : Math.max(from, 0);
  for (let count = 0; count < labels.length; count += 1) {
    const index = (start + count) % labels.length;
    if (usable(index) && labels[index]?.toLowerCase().startsWith(needle)) return index;
  }
  return labels.findIndex((label, index) => usable(index) && label.toLowerCase().includes(text));
}

const edgeGap = 4;

export function Mark({ kind, on, className = '' }: { kind: 'radio' | 'check' | 'switch'; on: boolean; className?: string }) {
  return (
    <span aria-hidden="true" data-on={on || undefined} className={`${kind}-mark ${className}`}>
      {kind === 'check' && on && <Icon name="check" className="size-2.5 [stroke-width:3.5]" />}
    </span>
  );
}

function Toggle({ type, role, mark, checked, onChange, label, disabled, name, title, className = '', children }: CheckProps & { type: 'checkbox' | 'radio'; role?: 'switch'; mark: 'radio' | 'check' | 'switch' }) {
  const Wrap = children === undefined ? 'span' : 'label';
  return (
    <Wrap title={title} className={`toggle-label ${className}`}>
      <span className="toggle">
        <input type={type} role={role} name={name} aria-label={label} checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
        <Mark kind={mark} on={checked} />
      </span>
      {children}
    </Wrap>
  );
}

export const Checkbox = (props: CheckProps) => <Toggle {...props} type="checkbox" mark="check" />;

export const Radio = (props: CheckProps) => <Toggle {...props} type="radio" mark="radio" />;

export const Switch = (props: CheckProps) => <Toggle {...props} type="checkbox" role="switch" mark="switch" />;

export function Range({ label, value, min, max, step = 1, onChange, disabled, className = '' }: RangeProps) {
  const fill = max === min ? 0 : ((value - min) / (max - min)) * 100;
  return (
    <input
      type="range"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(Number(event.target.value))}
      style={{ '--fill': `${fill}%` } as CSSProperties}
      className={`range ${className}`}
    />
  );
}

export function Select<V extends SelectValue>({ label, value, options, onChange, disabled = false, title, shown, listLabel, id, className = '' }: SelectProps<V>) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const box = useRef<HTMLSpanElement>(null);
  const drop = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const listId = useId();
  const chosen = options.findIndex((option) => option.value === value);
  const current = options[chosen];
  const usable = (index: number): boolean => {
    const option = options[index];
    return option !== undefined && (option.off ?? null) === null;
  };
  const close = (): void => setOpen(false);
  usePopup(open ? close : null, () => [box.current]);
  useLayoutEffect(() => {
    const box = list.current;
    const item = box?.querySelector<HTMLElement>('[data-active]');
    if (!open || box == null || item == null) return;
    const top = item.offsetTop - box.offsetTop;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (top + item.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = top + item.offsetHeight - box.clientHeight;
  }, [open, active]);
  const step = (from: number, by: 1 | -1): number => {
    for (let index = from + by; index >= 0 && index < options.length; index += by) if (usable(index)) return index;
    return from;
  };
  const edge = (by: 1 | -1): number => step(by === 1 ? -1 : options.length, by);
  const show = (at: number): void => {
    setActive(at);
    setOpen(true);
  };
  const pick = (index: number): void => {
    const option = options[index];
    if (option !== undefined && usable(index) && option.value !== value) onChange(option.value);
    setOpen(false);
  };
  const find = (char: string): number => {
    const now = Date.now();
    const text = now - typed.current.at < typeAheadMs ? typed.current.text + char : char;
    typed.current = { text, at: now };
    return typeAheadIndex(options.map((option) => option.label), text, open ? active : chosen, usable);
  };
  const key = (event: KeyboardEvent<HTMLButtonElement>): void => {
    const name = event.key;
    if (modifierKeys.has(name)) return;
    const typing = name.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && (name !== ' ' || (typed.current.text !== '' && Date.now() - typed.current.at < typeAheadMs));
    if (typing) {
      event.preventDefault();
      const at = find(name.toLowerCase());
      if (at >= 0) show(at);
      return;
    }
    typed.current = { text: '', at: 0 };
    const way = name === 'ArrowDown' || name === 'Home' ? 1 : -1;
    if (!open) {
      if (name === 'ArrowDown' || name === 'ArrowUp' || name === 'Enter' || name === ' ') {
        event.preventDefault();
        show(chosen >= 0 ? chosen : edge(1));
      } else if (name === 'Home' || name === 'End') {
        event.preventDefault();
        show(edge(way));
      }
      return;
    }
    if (name === 'ArrowDown' || name === 'ArrowUp') {
      event.preventDefault();
      setActive(step(active, way));
    } else if (name === 'Home' || name === 'End') {
      event.preventDefault();
      setActive(edge(way));
    } else if (name === 'Enter' || name === ' ') {
      event.preventDefault();
      pick(active);
    } else if (name === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (name === 'Tab') {
      pick(active);
    }
  };
  return (
    <span ref={box} data-own-keys className={`select-box ${className}`}>
      <button
        id={id}
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        data-value={String(value)}
        disabled={disabled}
        title={title}
        onClick={() => (open ? close() : show(chosen >= 0 ? chosen : edge(1)))}
        onKeyDown={key}
        onKeyUp={(event) => event.key === ' ' && event.preventDefault()}
        className="select"
      >
        <span className="min-w-0 flex-1 truncate">{shown ?? current?.label ?? ''}</span>
        {shown === undefined && current?.detail !== undefined && <span className="option-detail">{current.detail}</span>}
        <Icon name="down" className="size-3 flex-none text-faint" />
      </button>
      {open && (
        <Drop drop={drop}>
          <div ref={list} id={listId} role="listbox" aria-label={listLabel ?? label} className="flex max-h-72 min-h-0 flex-col overflow-y-auto">
            {options.map((option, index) => (
              <Fragment key={index}>
                {option.line === true && <div aria-hidden="true" className="my-1 h-px flex-none bg-line" />}
                <div
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={index === chosen}
                  aria-disabled={usable(index) ? undefined : true}
                  data-value={String(option.value)}
                  data-active={index === active || undefined}
                  title={option.off ?? option.title}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseMove={() => usable(index) && index !== active && setActive(index)}
                  onClick={() => usable(index) && pick(index)}
                  className="option"
                >
                  <span className="min-w-0 truncate">{option.label}</span>
                  {(option.off ?? option.detail) !== undefined && (option.off ?? option.detail) !== null && <span className="option-detail">{option.off ?? option.detail}</span>}
                </div>
              </Fragment>
            ))}
          </div>
        </Drop>
      )}
    </span>
  );
}

function useFitRight(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) return;
    Object.assign(element.style, { left: '', right: '' });
    let right = window.innerWidth - edgeGap;
    for (let node = element.parentElement?.parentElement ?? null; node !== null; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.overflowX !== 'visible') right = Math.min(right, node.getBoundingClientRect().right - edgeGap);
      if (style.position === 'fixed') break;
    }
    if (element.getBoundingClientRect().right > right) Object.assign(element.style, { left: 'auto', right: '0px' });
  });
}

function Drop({ drop, children }: { drop: RefObject<HTMLDivElement | null>; children: ReactNode }) {
  useOpenToRoom(drop, 'down');
  useFitRight(drop);
  return (
    <div ref={drop} onClick={(event) => event.preventDefault()} className="drop">
      {children}
    </div>
  );
}

const pad = (part: number): string => String(part).padStart(2, '0');

const dayText = (date: Date): string => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

function dayOf(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match === null ? null : new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

const plusDays = (date: Date, count: number): Date => new Date(date.getFullYear(), date.getMonth(), date.getDate() + count);

function plusMonths(date: Date, count: number): Date {
  const last = new Date(date.getFullYear(), date.getMonth() + count + 1, 0).getDate();
  return new Date(date.getFullYear(), date.getMonth() + count, Math.min(date.getDate(), last));
}

const today = (): Date => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
};

const weekdays = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

const shownDay = (value: string): string => dayOf(value)?.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) ?? 'Pick a day';

function Calendar({ label, value, back, onPick }: { label: string; value: string; back: RefObject<HTMLButtonElement | null>; onPick(value: string): void }) {
  const drop = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState(() => dayOf(value) ?? today());
  const focusText = dayText(focus);
  useLayoutEffect(() => {
    grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
  }, [focusText]);
  useEffect(
    () => () => {
      if (document.activeElement === null || document.activeElement === document.body) back.current?.focus();
    },
    [back],
  );
  const start = new Date(focus.getFullYear(), focus.getMonth(), 1);
  const first = plusDays(start, -((start.getDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, index) => plusDays(first, index));
  const now = dayText(today());
  const key = (event: KeyboardEvent<HTMLDivElement>): void => {
    const moves: Record<string, () => Date> = {
      ArrowLeft: () => plusDays(focus, -1),
      ArrowRight: () => plusDays(focus, 1),
      ArrowUp: () => plusDays(focus, -7),
      ArrowDown: () => plusDays(focus, 7),
      Home: () => plusDays(focus, -((focus.getDay() + 6) % 7)),
      End: () => plusDays(focus, 6 - ((focus.getDay() + 6) % 7)),
      PageUp: () => plusMonths(focus, event.shiftKey ? -12 : -1),
      PageDown: () => plusMonths(focus, event.shiftKey ? 12 : 1),
    };
    const move = moves[event.key];
    if (move !== undefined) {
      event.preventDefault();
      setFocus(move());
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onPick(focusText);
    }
  };
  useOpenToRoom(drop, 'down');
  useFitRight(drop);
  return (
    <div ref={drop} role="dialog" aria-label={label} onClick={(event) => event.preventDefault()} className="drop calendar">
      <div className="flex items-center justify-between gap-2 px-1 pb-1.5">
        <button type="button" aria-label="Previous month" onClick={() => setFocus(plusMonths(focus, -1))} className="calendar-step">
          <Icon name="right" className="size-3.5 rotate-180" />
        </button>
        <span aria-live="polite" className="text-[12.5px] text-text">
          {focus.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
        </span>
        <button type="button" aria-label="Next month" onClick={() => setFocus(plusMonths(focus, 1))} className="calendar-step">
          <Icon name="right" className="size-3.5" />
        </button>
      </div>
      <div ref={grid} role="grid" aria-label={label} onKeyDown={key} className="grid grid-cols-7 gap-0.5">
        <div role="row" className="contents">
          {weekdays.map((day) => (
            <span key={day} role="columnheader" className="calendar-head">
              {day}
            </span>
          ))}
        </div>
        {[0, 1, 2, 3, 4, 5].map((week) => (
          <div key={week} role="row" className="contents">
            {days.slice(week * 7, week * 7 + 7).map((day) => {
              const text = dayText(day);
              return (
                <button
                  key={text}
                  type="button"
                  role="gridcell"
                  aria-label={day.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                  aria-selected={text === value}
                  aria-current={text === now ? 'date' : undefined}
                  data-day={text}
                  data-outside={day.getMonth() !== focus.getMonth() || undefined}
                  tabIndex={text === focusText ? 0 : -1}
                  onClick={() => onPick(text)}
                  className="calendar-day"
                >
                  {day.getDate()}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="flex justify-between gap-2 pt-1.5">
        <button type="button" onClick={() => onPick(now)} className="btn btn-plain h-7 px-2 text-[12px]">
          Today
        </button>
        <button type="button" onClick={() => onPick('')} className="btn btn-plain h-7 px-2 text-[12px]">
          Clear
        </button>
      </div>
    </div>
  );
}

export function DateField({ label, value, onChange, disabled = false, className = '' }: DateFieldProps) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  usePopup(open ? () => setOpen(false) : null, () => [box.current]);
  const pick = (next: string): void => {
    setOpen(false);
    button.current?.focus();
    if (next !== value) onChange(next);
  };
  return (
    <span ref={box} data-own-keys className={`select-box ${className}`}>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-value={value}
        disabled={disabled}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (!open && event.key === 'ArrowDown') {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className="select"
      >
        <span className={`min-w-0 flex-1 truncate ${value === '' ? 'text-faint' : ''}`}>{shownDay(value)}</span>
        <Icon name="down" className="size-3 flex-none text-faint" />
      </button>
      {open && <Calendar label={label} value={value} back={button} onPick={pick} />}
    </span>
  );
}
