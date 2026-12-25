import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type MouseEvent } from 'react';
import { keepWarmText, type KeepWarmView } from '@harness/protocol/keep-warm';
import { formTemplate } from './FitValue.tsx';
import { Icon } from './icons.tsx';
import { play } from './impulse.ts';
import { OptionMark, OptionRow, toggleClass, ToggleSize, useRowLook } from './rowLook.tsx';
import { fitWidth, keepWarmOffText, keepWarmPlan, pendingView, warmDetail, warmFace, type WarmFace } from './warmFace.ts';

export function KeepWarmMark({ view }: { view: KeepWarmView | undefined }) {
  if (view === undefined) return null;
  return (
    <span data-testid="keep-warm-mark" title={keepWarmText(view)} className={`keep-warm-mark flex-none ${view.blocked === null ? 'text-acc2' : 'text-faint'}`}>
      <Icon name="flame" className="size-3" />
    </span>
  );
}

const growMs = 200;

const toneClass = { faint: 'text-faint', urgent: 'text-red', on: 'text-muted', blocked: 'text-faint' } as const;

type WarmProps = { view?: KeepWarmView | undefined; planned?: boolean; cacheAt?: number | null; hours: number; minutes: number; onToggle(on: boolean): void; onMenu(at: { x: number; y: number }): void };

export function KeepWarmButton(props: WarmProps) {
  const look = useRowLook();
  if (look.kind === 'mark') return (props.planned ?? props.view !== undefined) ? <OptionMark icon="flame" className={props.view?.blocked == null ? 'text-acc2' : 'text-acc2 opacity-60'} /> : null;
  if (look.kind === 'size') return <ToggleSize icon="flame" />;
  return look.kind === 'row' && look.page !== null ? null : <WarmToggle {...props} />;
}

function WarmToggle({ view, planned, cacheAt = null, hours, minutes, onToggle, onMenu }: WarmProps) {
  const row = useRowLook().kind === 'row';
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLSpanElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  const tail = useRef<HTMLSpanElement>(null);
  const [want, setWant] = useState<boolean | null>(null);
  const [tick, setTick] = useState(0);
  const [width, setWidth] = useState<number | null>(null);
  const growth = useRef<Animation | null>(null);
  const shown = useRef<number | null>(null);
  const now = Date.now();
  const held = planned ?? view !== undefined;
  const on = want ?? held;
  const face: WarmFace = planned !== undefined && on ? { on, lead: '', end: '', tone: 'on', hover: keepWarmPlan(hours, minutes), wait: null } : warmFace(on ? (view ?? pendingView(cacheAt, now, hours, minutes)) : undefined, cacheAt, now, hours, minutes);
  const key = `${face.on}-${face.lead === ''}`;
  const born = useRef<string | null>(key);
  if (born.current !== key) born.current = null;
  useEffect(() => setWant(null), [held]);
  useEffect(() => {
    if (want === null) return;
    const timer = setTimeout(() => setWant(null), 2000);
    return () => clearTimeout(timer);
  }, [want]);
  useEffect(() => {
    if (face.wait === null) return;
    const timer = setTimeout(() => setTick((count) => count + 1), face.wait + 10);
    return () => clearTimeout(timer);
  }, [tick, face.lead, face.wait === null]);
  useLayoutEffect(() => {
    const wrap = box.current;
    const before = growth.current?.playState === 'running' && wrap !== null ? wrap.offsetWidth : shown.current;
    shown.current = width;
    if (wrap === null || width === null || before === null || before === width || typeof wrap.animate !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    growth.current?.cancel();
    growth.current = wrap.animate([{ width: `${before}px` }, { width: `${width}px` }], { duration: growMs, easing: 'ease-out' });
  }, [width]);
  const lead = face.lead;
  useLayoutEffect(() => {
    const own = button.current;
    const wrap = box.current;
    const full = text.current;
    const end = tail.current;
    if (own === null || wrap === null || full === null || end === null) return;
    const line = own.closest('.prompt-line');
    const measure = (): void => {
      if (lead === '') return setWidth(0);
      const growers = line === null ? [] : [...line.children].filter((child) => !child.contains(own) && getComputedStyle(child).flexGrow !== '0');
      const free = growers.reduce((sum, child) => sum + (child as HTMLElement).offsetWidth - (parseFloat(getComputedStyle(child).minWidth) || 0), 0) - Math.max(0, (line?.scrollWidth ?? 0) - (line?.clientWidth ?? 0));
      const squeezed = free === 0 && line !== null && [...line.querySelectorAll(':scope > button, :scope > * > button, :scope > * > * > button')].some((other) => other !== own && (other.scrollHeight > other.clientHeight + 1 || other.scrollWidth > other.clientWidth + 1));
      const room = line === null || growers.length === 0 ? Infinity : wrap.offsetWidth + (squeezed ? -1 : free);
      setWidth(fitWidth(full.offsetWidth, end.offsetWidth, room));
    };
    measure();
    if (line === null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(line);
    for (const child of line.children) observer.observe(child);
    return () => observer.disconnect();
  }, [formTemplate(lead), face.end]);
  const toggle = (): void => {
    setWant(!on);
    onToggle(!on);
  };
  if (row) return <OptionRow icon="flame" tone={!on ? undefined : face.tone === 'blocked' ? 'text-acc2 opacity-60' : 'text-acc2'} label="Keep warm" detail={warmDetail(face, hours, minutes)} on={on} title={face.hover} testId="keep-warm-option" onSelect={toggle} onMenu={onMenu} />;
  return (
    <button
      ref={button}
      type="button"
      aria-label="Keep warm"
      aria-pressed={on}
      data-testid="keep-warm-toggle"
      data-on={on || undefined}
      title={face.hover}
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        play(event.currentTarget);
        toggle();
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu({ x: event.clientX, y: event.clientY });
      }}
      className={`warm-toggle ${toggleClass} ${on ? 'border-acc' : 'border-line2 text-faint hover:text-muted'}`}
    >
      <Icon name="flame" className={`size-3.5 flex-none ${!on ? '' : face.tone === 'blocked' ? 'text-acc2 opacity-60' : 'text-acc2'}`} />
      <span ref={box} className="warm-text" style={width === null ? undefined : { width }}>
        <span key={key} ref={text} className={`flex-none pl-1.5 font-mono text-xs whitespace-pre tabular-nums ${toneClass[face.tone]} ${born.current === null ? 'warm-in' : ''}`}>
          {lead}
          <span ref={tail}>{face.end === '' ? '' : ` · ${face.end}`}</span>
        </span>
      </span>
    </button>
  );
}

const stop = (event: MouseEvent | DragEvent): void => event.stopPropagation();

export function TabWarmToggle({ view, hours, minutes, onToggle }: { view: KeepWarmView | undefined; hours: number; minutes: number; onToggle(): void }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label="Keep warm"
      aria-pressed={view !== undefined}
      data-testid="tab-keep-warm"
      title={view === undefined ? keepWarmOffText(hours, minutes) : keepWarmText(view)}
      draggable
      onDragStart={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onMouseDown={stop}
      onDoubleClick={stop}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      data-blocked={(view !== undefined && view.blocked !== null) || undefined}
      className="tab-warm"
    >
      <Icon name="flame" className="size-3" />
    </button>
  );
}
