import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import type { CheckProps, DateFieldProps, RangeProps, SegmentsProps, SelectOption, SelectProps, SelectValue } from '@harness/extension-api';
import { Icon } from './icons.tsx';
import { useOpenToRoom, zoomOf } from './float.ts';
import { findOptions, type Span } from './optionSearch.ts';
import { touchFirst, usePhone } from './compact/mode.ts';
import { Sheet, SheetRow } from './compact/Sheet.tsx';
import { dayWithYear, weekday } from '@harness/protocol/when';
import { usePopup } from './popups.ts';
import { Wait } from './Wait.tsx';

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

export const searchFrom = 11;

const pageRows = 10;

export function Marked({ text, spans }: { text: string; spans: readonly Span[] }) {
  if (spans.length === 0) return text;
  return (
    <>
      {spans.map(([from, to], index) => (
        <Fragment key={from}>
          {text.slice(spans[index - 1]?.[1] ?? 0, from)}
          <mark className="match">{text.slice(from, to)}</mark>
        </Fragment>
      ))}
      {text.slice(spans.at(-1)?.[1] ?? 0)}
    </>
  );
}

export function FindField({ label, hint = 'Find', text, onText, controls, active, onKeyDown, field }: { label: string; hint?: string | undefined; text: string; onText(text: string): void; controls?: string; active?: string | undefined; onKeyDown?(event: KeyboardEvent<HTMLInputElement>): void; field?: RefObject<HTMLInputElement | null> }) {
  const own = useRef<HTMLInputElement>(null);
  const input = field ?? own;
  useLayoutEffect(() => {
    if (touchFirst()) return;
    input.current?.focus({ preventScroll: true });
    input.current?.setSelectionRange(text.length, text.length);
  }, []);
  return (
    <>
      <Icon name="search" className="size-3 flex-none text-faint" />
      <input ref={input} type="text" role="searchbox" aria-label={label} aria-controls={controls} aria-activedescendant={active} placeholder={hint} spellCheck={false} autoComplete="off" value={text} onChange={(event) => onText(event.target.value)} onKeyDown={onKeyDown} />
    </>
  );
}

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

export function Segments<V extends SelectValue>({ label, value, options, onChange, className = '' }: SegmentsProps<V>) {
  return (
    <div role="group" aria-label={label} className={`segments ${className}`}>
      {options.map((option) => (
        <button key={String(option.value)} type="button" aria-pressed={option.value === value} title={option.title} onClick={() => option.value !== value && onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

const slowSendMs = 80;
const slowEchoMs = 800;

function useSlowValue(value: number, onChange: (value: number) => void): [number, (value: number) => void] {
  const [draft, setDraft] = useState<number | null>(null);
  const send = useRef(onChange);
  send.current = onChange;
  const waiting = useRef<{ value: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const sentAt = useRef(0);
  const flush = (): void => {
    if (waiting.current === null) return;
    clearTimeout(waiting.current.timer);
    const next = waiting.current.value;
    waiting.current = null;
    sentAt.current = Date.now();
    send.current(next);
  };
  useEffect(() => flush, []);
  useEffect(() => {
    if (draft === null) return;
    const timer = setTimeout(() => setDraft(null), slowEchoMs);
    return () => clearTimeout(timer);
  }, [draft]);
  const change = (next: number): void => {
    setDraft(next);
    if (waiting.current !== null) clearTimeout(waiting.current.timer);
    waiting.current = { value: next, timer: setTimeout(flush, Math.max(0, sentAt.current + slowSendMs - Date.now())) };
  };
  return [draft ?? value, change];
}

function SlowRange({ value: stored, onChange: save, ...props }: Omit<RangeProps, 'slow'>) {
  const [value, onChange] = useSlowValue(stored, save);
  return <PlainRange {...props} value={value} onChange={onChange} />;
}

export function Range({ slow = false, ...props }: RangeProps) {
  return slow ? <SlowRange {...props} /> : <PlainRange {...props} />;
}

function PlainRange({ label, value, min, max, step = 1, onChange, disabled, className = '' }: Omit<RangeProps, 'slow'>) {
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

export function Select<V extends SelectValue>({ label, value, options: given, optionFor, findHint, onChange, disabled = false, title, shown, listLabel, id, className = '' }: SelectProps<V> & { optionFor?(text: string): Promise<SelectOption<V> | null> }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [text, setText] = useState('');
  const [made, setMade] = useState<{ text: string; option: SelectOption<V> } | null>(null);
  const [answered, setAnswered] = useState('');
  const box = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const drop = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const entered = useRef('');
  const listId = useId();
  const phone = usePhone();
  const looks = optionFor !== undefined && text !== '' && answered !== text;
  const extra = made?.text === text ? made.option : null;
  const options = extra === null ? given : [...given, extra];
  const searches = given.length >= searchFrom || findHint !== undefined || optionFor !== undefined;
  const matches = findOptions(given, text).filter((item) => given[item.index]?.value !== extra?.value);
  const extraRow = extra === null ? [] : [{ index: given.length, label: [], detail: [] }];
  const found = extra?.off ? [...matches, ...extraRow] : [...extraRow, ...matches];
  const order = found.map((item) => item.index);
  const chosen = options.findIndex((option) => option.value === value);
  const current = options[chosen];
  const usable = (index: number): boolean => {
    const option = options[index];
    return option !== undefined && (option.off ?? null) === null;
  };
  const close = (): void => {
    setOpen(false);
    setText('');
  };
  usePopup(open && !phone ? close : null, () => [box.current], open ? () => escape() : null);
  useEffect(() => {
    if (!open || text === '' || optionFor === undefined) return;
    let on = true;
    void optionFor(text).then((option) => {
      if (!on) return;
      setAnswered(text);
      if (option === null) return;
      setMade({ text, option });
      if (option.off) return;
      if (entered.current === text) takeNow.current(option);
      else setActive(given.length);
    });
    return () => {
      on = false;
    };
  }, [open, text]);
  useLayoutEffect(() => {
    const box = list.current;
    const item = box?.querySelector<HTMLElement>('[data-active]');
    if (!open || box == null || item == null) return;
    const top = item.offsetTop - box.offsetTop;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (top + item.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = top + item.offsetHeight - box.clientHeight;
  }, [open, active, text]);
  const step = (from: number, by: 1 | -1, rows = 1): number => {
    let at = from;
    let left = rows;
    for (let place = order.indexOf(from) + by; place >= 0 && place < order.length && left > 0; place += by) {
      const index = order[place] as number;
      if (!usable(index)) continue;
      at = index;
      left -= 1;
    }
    return at;
  };
  const edge = (by: 1 | -1): number => (by === 1 ? order : order.toReversed()).find(usable) ?? -1;
  const show = (at: number, query = ''): void => {
    entered.current = '';
    setActive(query === '' ? at : (findOptions(given, query).find((item) => usable(item.index))?.index ?? -1));
    setText(query);
    setOpen(true);
  };
  const search = (query: string): void => show(chosen >= 0 ? chosen : edge(1), query);
  const back = (): void => {
    if (field.current !== null && document.activeElement === field.current) button.current?.focus();
  };
  const escape = (): void => {
    if (text !== '') return search('');
    back();
    close();
  };
  const take = (option: SelectOption<V> | undefined): void => {
    if (option !== undefined && option.value !== value) onChange(option.value);
    back();
    close();
  };
  const takeNow = useRef(take);
  takeNow.current = take;
  const pick = (index: number): void => take(usable(index) ? options[index] : undefined);
  const find = (char: string): number => {
    const now = Date.now();
    const text = now - typed.current.at < typeAheadMs ? typed.current.text + char : char;
    typed.current = { text, at: now };
    return typeAheadIndex(options.map((option) => option.label), text, open ? active : chosen, usable);
  };
  const listKey = (event: KeyboardEvent<HTMLElement>): boolean => {
    const name = event.key;
    if (name === 'ArrowDown' || name === 'ArrowUp') setActive(active < 0 ? edge(1) : step(active, name === 'ArrowDown' ? 1 : -1));
    else if (name === 'PageDown' || name === 'PageUp') setActive(active < 0 ? edge(1) : step(active, name === 'PageDown' ? 1 : -1, pageRows));
    else if (name !== 'Enter') return false;
    else if (looks) entered.current = text;
    else if (active >= 0) pick(active);
    event.preventDefault();
    return true;
  };
  const fieldKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing || listKey(event)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      escape();
    } else if (event.key === 'Tab') pick(active);
  };
  const key = (event: KeyboardEvent<HTMLButtonElement>): void => {
    const name = event.key;
    if (modifierKeys.has(name)) return;
    const typing = name.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && (name !== ' ' || (!searches && typed.current.text !== '' && Date.now() - typed.current.at < typeAheadMs));
    if (typing) {
      event.preventDefault();
      if (searches) return search(open ? text + name : name);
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
    if (listKey(event)) return;
    if (name === 'Home' || name === 'End') {
      event.preventDefault();
      setActive(edge(way));
    } else if (name === ' ') {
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
  const detailed = shown === undefined && current?.detail !== undefined;
  const activeId = open && active >= 0 ? `${listId}-${active}` : undefined;
  return (
    <span ref={box} data-own-keys className={`select-box ${className}`}>
      <button
        ref={button}
        id={id}
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={activeId}
        data-value={String(value)}
        disabled={disabled}
        title={title}
        onClick={() => (open ? close() : show(chosen >= 0 ? chosen : edge(1)))}
        onKeyDown={key}
        onKeyUp={(event) => event.key === ' ' && event.preventDefault()}
        className="select"
      >
        {shown === undefined && (current?.pickedIcon ?? current?.icon)}
        <span className={`truncate ${detailed ? 'max-w-[70%] flex-none' : 'min-w-0 flex-1'}`}>{shown ?? current?.label ?? ''}</span>
        {detailed && <span className="flex-1" />}
        {detailed && <span className="option-detail">{current?.detail}</span>}
        <Icon name="down" className="size-3 flex-none text-faint" />
      </button>
      {open && phone && (
        <Sheet label={listLabel ?? label} title={label} onClose={close}>
          {searches && (
            <div className="sheet-search">
              <label className="sheet-find">
                <FindField label={`Find in ${listLabel ?? label}`} hint={findHint} text={text} onText={search} controls={listId} field={field} />
              </label>
            </div>
          )}
          <ChosenList id={listId} label={listLabel ?? label}>
            {found.length === 0 && (looks ? <Wait text="Looking…" className="sheet-heading min-h-[calc(1lh+14px)]!" /> : <p className="sheet-heading">No match</p>)}
            {found.map(({ index, label: spans }, place) => {
              const option = options[index] as (typeof options)[number];
              const { section } = option;
              const heads = text === '' && section !== undefined && section.id !== (options[found[place - 1]?.index ?? -1]?.section?.id ?? null);
              const icon = option.icon ?? (text === '' ? undefined : section?.icon);
              return (
                <Fragment key={index}>
                  {heads && (
                    <div data-testid="option-heading" className="sheet-heading flex items-center gap-2">
                      {section.icon}
                      <span className="min-w-0 truncate">{section.name}</span>
                      {section.note}
                    </div>
                  )}
                  {option.line === true && text === '' && <div aria-hidden="true" className="sheet-line" />}
                  <SheetRow role="option" {...(icon === undefined ? {} : { icon })} label={<Marked text={option.label} spans={spans} />} detail={option.detail} checked={index === chosen} off={usable(index) ? null : (option.off ?? null)} onSelect={() => pick(index)} />
                </Fragment>
              );
            })}
          </ChosenList>
        </Sheet>
      )}
      {open && !phone && (
        <Drop drop={drop} list={searches ? list : null}>
          {searches && (
            <div className="option-search">
              <FindField label={`Find in ${listLabel ?? label}`} hint={findHint} text={text} onText={search} controls={listId} active={activeId} onKeyDown={fieldKey} field={field} />
            </div>
          )}
          <div ref={list} id={listId} role="listbox" aria-label={listLabel ?? label} onMouseDown={(event) => event.preventDefault()} className="flex max-h-72 min-h-0 flex-col overflow-y-auto">
            {found.length === 0 && (looks ? <Wait text="Looking…" className="option option-none min-h-[calc(1lh+8px)]!" /> : <div className="option option-none">No match</div>)}
            {found.map(({ index, label: labelSpans, detail: detailSpans }, place) => {
              const option = options[index] as (typeof options)[number];
              const detail = option.off || option.detail;
              const { section } = option;
              const heads = text === '' && section !== undefined && section.id !== (options[found[place - 1]?.index ?? -1]?.section?.id ?? null);
              return (
                <Fragment key={index}>
                  {heads && (
                    <div data-testid="option-heading" className={`option-heading ${place === 0 ? '' : 'mt-1 border-t border-line'}`}>
                      {section.icon}
                      <span className="truncate">{section.name}</span>
                      {section.note !== undefined && <span className="option-detail">{section.note}</span>}
                    </div>
                  )}
                  {option.line === true && text === '' && <div aria-hidden="true" className="my-1 h-px flex-none bg-line" />}
                  <div
                    id={`${listId}-${index}`}
                    role="option"
                    aria-selected={index === chosen}
                    aria-disabled={usable(index) ? undefined : true}
                    data-value={String(option.value)}
                    data-active={index === active || undefined}
                    title={option.off || option.title}
                    onMouseMove={() => usable(index) && index !== active && setActive(index)}
                    onClick={() => usable(index) && pick(index)}
                    className="option"
                  >
                    {option.icon ?? (text === '' ? null : section?.icon)}
                    <span className={`truncate ${detail === undefined || detail === null ? 'min-w-0' : 'max-w-[70%] flex-none'}`}>
                      <Marked text={option.label} spans={labelSpans} />
                    </span>
                    {detail !== undefined && detail !== null && (
                      <span className="option-detail">
                        <Marked text={detail} spans={option.off ? [] : detailSpans} />
                      </span>
                    )}
                  </div>
                </Fragment>
              );
            })}
          </div>
        </Drop>
      )}
    </span>
  );
}

function ChosenList({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, []);
  return (
    <div ref={list} id={id} role="listbox" aria-label={label} className="sheet-part">
      {children}
    </div>
  );
}

export function useFitRight(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const element = ref.current;
    const opener = element?.parentElement?.getBoundingClientRect();
    if (element === null || opener === undefined) return;
    Object.assign(element.style, { left: '', right: '', maxWidth: '' });
    let left = edgeGap;
    let right = window.innerWidth - edgeGap;
    for (let node = element.parentElement?.parentElement ?? null; node !== null; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.overflowX !== 'visible') {
        const clip = node.getBoundingClientRect();
        left = Math.max(left, clip.left + edgeGap);
        right = Math.min(right, clip.right - edgeGap);
      }
      if (style.position === 'fixed') break;
    }
    const width = element.getBoundingClientRect().width;
    if (opener.left + width <= right) return;
    if (opener.right - width >= left) Object.assign(element.style, { left: 'auto', right: '0px' });
    else Object.assign(element.style, { left: `${(Math.max(left, right - width) - opener.left) / zoomOf(element)}px`, maxWidth: `${(right - left) / zoomOf(element)}px` });
  });
}

function Drop({ drop, list, children }: { drop: RefObject<HTMLDivElement | null>; list: RefObject<HTMLDivElement | null> | null; children: ReactNode }) {
  useOpenToRoom(drop, 'down');
  useLayoutEffect(() => {
    if (list === null || drop.current === null || list.current === null) return;
    drop.current.style.width = `${drop.current.offsetWidth}px`;
    if (drop.current.style.bottom === '100%') list.current.style.height = `${list.current.offsetHeight}px`;
  }, []);
  useFitRight(drop);
  useLayoutEffect(() => {
    drop.current?.toggleAttribute('data-up', drop.current.style.bottom === '100%');
  });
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

const shownDay = (value: string): string => {
  const day = dayOf(value);
  return day === null ? 'Pick a day' : dayWithYear(day);
};

function Calendar({ label, value, back, sheet, onPick }: { label: string; value: string; back: RefObject<HTMLButtonElement | null>; sheet: boolean; onPick(value: string): void }) {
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
    <div ref={sheet ? undefined : drop} role={sheet ? undefined : 'dialog'} aria-label={sheet ? undefined : label} onClick={(event) => event.preventDefault()} className={sheet ? 'sheet-calendar' : 'drop calendar'}>
      <div className="flex items-center justify-between gap-2 px-1 pb-1.5">
        <button type="button" aria-label="Previous month" onClick={() => setFocus(plusMonths(focus, -1))} className="calendar-step">
          <Icon name="right" className="size-3.5 rotate-180" />
        </button>
        <span aria-live="polite" className="text-base text-text">
          {dayWithYear(focus).replace(/^\d+ /, '')}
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
                  aria-label={`${weekday(day)} ${dayWithYear(day)}`}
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
        <button type="button" onClick={() => onPick(now)} className="btn btn-plain h-7 px-2 text-sm">
          Today
        </button>
        <button type="button" onClick={() => onPick('')} className="btn btn-plain h-7 px-2 text-sm">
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
  const phone = usePhone();
  const close = (): void => setOpen(false);
  usePopup(open && !phone ? close : null, () => [box.current]);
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
      {open && !phone && <Calendar label={label} value={value} back={button} sheet={false} onPick={pick} />}
      {open && phone && (
        <Sheet label={label} title={label} onClose={close}>
          <Calendar label={label} value={value} back={button} sheet onPick={pick} />
        </Sheet>
      )}
    </span>
  );
}
