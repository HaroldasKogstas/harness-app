import { use, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { StatusFace, StatusPart } from '../extensions.tsx';
import { Icon } from '../icons.tsx';
import { RestsOutOfSight } from '../shown.tsx';
import { PanelGoContext } from './arrange.ts';
import { usePhone } from './mode.ts';
import type { PanelPlace } from './panelBack.ts';
import { PhoneActions, PhoneLayer, PhoneMenu, PhoneTitle } from './screen.tsx';
import './panel.css';

function StatusRow({ parts }: { parts: StatusPart[] }) {
  const go = use(PanelGoContext);
  const row = useRef<HTMLDivElement>(null);
  const shape = parts.map((part) => part.id).join(' ');
  useLayoutEffect(() => {
    const element = row.current;
    if (element === null || typeof ResizeObserver === 'undefined') return;
    const items = [...element.children] as HTMLElement[];
    const mark = (): void => {
      element.toggleAttribute('data-empty', items.every((item) => item.offsetWidth === 0));
      element.toggleAttribute('data-before', element.scrollLeft > 1);
      element.toggleAttribute('data-after', element.scrollWidth - element.clientWidth - element.scrollLeft > 1);
    };
    const observer = new ResizeObserver(mark);
    for (const item of [element, ...items]) observer.observe(item);
    element.addEventListener('scroll', mark, { passive: true });
    mark();
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', mark);
    };
  }, [shape]);
  if (parts.length === 0) return null;
  return (
    <div
      ref={row}
      role="group"
      aria-label="Status line"
      data-testid="phone-status"
      onClickCapture={(event) => {
        event.preventDefault();
        event.stopPropagation();
        const id = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-module]')?.dataset['module'] : undefined;
        if (id !== undefined) go?.show(id);
      }}
      className="status-low phone-status"
    >
      {parts.map((part) => (
        <section key={part.id} aria-label={part.title} data-module={part.id} onContextMenu={part.onMenu} className="slot">
          <RestsOutOfSight element={() => row.current?.querySelector<HTMLElement>(`[data-module="${part.id}"]`)}>{part.body}</RestsOutOfSight>
        </section>
      ))}
    </div>
  );
}

const wideAt = new Map<number, ReadonlySet<string>>();

function StatusTiles({ parts }: { parts: StatusPart[] }) {
  const shown = use(PanelGoContext)?.shown ?? null;
  const tiles = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState<ReadonlySet<string>>(() => wideAt.get(innerWidth) ?? new Set());
  const shape = parts.map((part) => part.id).join(' ');
  useLayoutEffect(() => {
    if (tiles.current === null || typeof ResizeObserver === 'undefined') return;
    const slots = [...tiles.current.children] as HTMLElement[];
    const isCut = (slot: HTMLElement, kind: string): boolean => [...slot.querySelectorAll(`.type-status-${kind}`)].some((part) => [part, ...part.querySelectorAll('.truncate')].some((text) => text.scrollWidth > text.clientWidth + 1));
    const hasNoName = (slot: HTMLElement): boolean => slot.querySelector('.slot-icon') !== null && slot.querySelector('.type-status-label') === null;
    const measure = (settled: boolean): void => {
      const cut = slots.filter((slot) => slot.querySelector('[role="status"]') === null && (isCut(slot, 'value') || (settled && (hasNoName(slot) || isCut(slot, 'label'))))).map((slot) => slot.dataset['module'] ?? '');
      setWide((known) => {
        const next = cut.every((id) => known.has(id)) ? known : new Set([...known, ...cut]);
        wideAt.set(innerWidth, next);
        return next;
      });
    };
    let frame = 0;
    const settle = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => (frame = requestAnimationFrame(() => measure(true))));
    };
    const sizes = new ResizeObserver(settle);
    const texts = new MutationObserver(settle);
    for (const slot of slots) {
      sizes.observe(slot);
      texts.observe(slot, { subtree: true, childList: true, characterData: true });
    }
    measure(false);
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      texts.disconnect();
    };
  }, [shape]);
  useEffect(() => {
    if (shown !== null) tiles.current?.querySelector('[data-found]')?.scrollIntoView({ block: 'nearest' });
  }, [shown]);
  if (parts.length === 0) return null;
  return (
    <div ref={tiles} role="group" aria-label="Status line" data-testid="phone-tiles" className="phone-tiles">
      {parts.map((part) => (
        <section key={part.id} aria-label={part.title} data-module={part.id} data-wide={part.size.width === 2 || wide.has(part.id) || undefined} data-tall={part.size.height === 2 || undefined} data-found={shown?.id === part.id || undefined} onContextMenu={part.onMenu} className="slot">
          {part.body}
        </section>
      ))}
    </div>
  );
}

export const statusRowFace: StatusFace = { low: true, show: (parts) => <StatusRow parts={parts} /> };

export const statusTilesFace: StatusFace = { low: false, show: (parts) => <StatusTiles parts={parts} /> };

export function PhonePanel({ sub, status, rail, place, statusOn, onStatusOn, onBack }: { sub: string | undefined; status: ReactNode; rail: ReactNode; place: RefObject<PanelPlace>; statusOn: boolean; onStatusOn(): void; onBack(): void }) {
  const go = use(PanelGoContext);
  const phone = usePhone();
  const parts = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (place.current.keep) parts.current?.scrollTo({ top: place.current.top });
  }, []);
  return (
    <PhoneLayer>
      <PhoneTitle title="Session panel" sub={sub ?? null} back={onBack} />
      <PhoneActions>
        <button type="button" aria-label="Arrange" onClick={() => go?.arrange()}>
          <Icon name="sort" />
        </button>
      </PhoneActions>
      <PhoneMenu items={[{ id: 'status-in-chat', label: 'Show the status line in the chat', toggle: true, checked: statusOn, run: onStatusOn }]} />
      <div
        ref={parts}
        data-testid={phone ? 'phone-panel' : undefined}
        onScroll={(event) => {
          if (event.target === event.currentTarget) place.current.top = event.currentTarget.scrollTop;
        }}
        className={phone ? 'phone-panel-parts' : 'contents'}
      >
        {phone && status}
        {rail}
      </div>
    </PhoneLayer>
  );
}
