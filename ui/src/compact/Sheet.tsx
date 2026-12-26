import { createContext, use, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import type { SheetProps, SheetRowProps } from '@harness/extension-api';
import { focusBack, focusBefore, focusComesFrom } from '../float.ts';
import { Icon } from '../icons.tsx';
import { PathText } from '../PathText.tsx';
import { usePopup } from '../popups.ts';
import { touchFirst } from './mode.ts';
import './phone.css';
import './pages.css';
import './pages2.css';
import './git.css';
import './form.css';

export type SheetLink = { body: HTMLElement; close(): void };

export const SheetContext = createContext<SheetLink | null>(null);

const PageBack = createContext<(() => void) | null>(null);

const leaveMs = 180;

const flingSpeed = 0.3;

const pullFar = 160;

const calm = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const pullCloses = (pulled: number, height: number, speed: number): boolean => pulled > Math.min(height * 0.35, pullFar) || (pulled > 24 && speed > flingSpeed);

function scrolledIn(target: EventTarget | null, panel: HTMLElement): boolean {
  for (let node = target instanceof Element ? target : null; node !== null && node !== panel; node = node.parentElement) if (node.scrollTop > 0) return true;
  return false;
}

function usePull(root: RefObject<HTMLElement | null>, panel: RefObject<HTMLElement | null>, onClose: RefObject<() => void>, off: boolean): void {
  useEffect(() => {
    const sheet = root.current;
    const element = panel.current;
    if (off || sheet === null || element === null) return;
    let start: { x: number; y: number } | null = null;
    let pulling = false;
    let pulled = 0;
    let last = { y: 0, at: 0 };
    let speed = 0;
    let timer = 0;
    const show = (by: number): void => {
      element.style.transform = by === 0 ? '' : `translateY(${by}px)`;
      sheet.style.setProperty('--sheet-left', String(1 - Math.min(1, by / element.offsetHeight)));
    };
    const begin = (event: TouchEvent): void => {
      if (pulling) return;
      const touch = event.touches[0];
      start = event.touches.length !== 1 || touch === undefined || scrolledIn(event.target, element) || (event.target instanceof Element && event.target.closest('.range, [data-own-touch]') !== null) ? null : { x: touch.clientX, y: touch.clientY };
      last = { y: start?.y ?? 0, at: event.timeStamp };
      speed = 0;
    };
    const move = (event: TouchEvent): void => {
      const touch = event.touches[0];
      if (start === null || touch === undefined) return;
      const down = touch.clientY - start.y;
      if (!pulling) {
        if (down === 0 && touch.clientX === start.x) return;
        if (down <= Math.abs(touch.clientX - start.x) || !event.cancelable) {
          start = null;
          return;
        }
        pulling = true;
        sheet.dataset['pulling'] = '';
      }
      event.preventDefault();
      pulled = Math.max(0, down);
      const passed = event.timeStamp - last.at;
      if (passed > 0) speed = (touch.clientY - last.y) / passed;
      last = { y: touch.clientY, at: event.timeStamp };
      show(pulled);
    };
    const end = (event: TouchEvent): void => {
      if (!pulling) return;
      pulling = false;
      start = null;
      delete sheet.dataset['pulling'];
      const height = element.offsetHeight;
      if (event.type === 'touchcancel' || !pullCloses(pulled, height, event.timeStamp - last.at > 80 ? 0 : speed)) return show(0);
      sheet.dataset['gone'] = '';
      show(height);
      timer = window.setTimeout(() => onClose.current(), calm() ? 0 : leaveMs);
    };
    element.addEventListener('touchstart', begin, { passive: true });
    element.addEventListener('touchmove', move, { passive: false });
    element.addEventListener('touchend', end);
    element.addEventListener('touchcancel', end);
    return () => {
      window.clearTimeout(timer);
      element.removeEventListener('touchstart', begin);
      element.removeEventListener('touchmove', move);
      element.removeEventListener('touchend', end);
      element.removeEventListener('touchcancel', end);
    };
  }, [root, panel, onClose, off]);
}

function useLeave(root: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const element = root.current;
    const openedAt = performance.now();
    return () => {
      if (element === null || !element.isConnected || 'gone' in element.dataset || calm() || performance.now() - openedAt < 60) return;
      const ghost = element.cloneNode(true) as HTMLElement;
      ghost.inert = true;
      ghost.setAttribute('aria-hidden', 'true');
      ghost.dataset['leaving'] = '';
      delete ghost.dataset['testid'];
      for (const part of ghost.querySelectorAll('[id], [data-testid], [aria-modal]')) for (const name of ['id', 'data-testid', 'aria-modal']) part.removeAttribute(name);
      const from = [...element.querySelectorAll('.sheet-scroll')];
      document.body.append(ghost);
      [...ghost.querySelectorAll('.sheet-scroll')].forEach((area, index) => (area.scrollTop = from[index]?.scrollTop ?? 0));
      window.setTimeout(() => ghost.remove(), leaveMs + 20);
    };
  }, [root]);
}

const typed = 'input, textarea, [contenteditable="true"], [contenteditable="plaintext-only"]';

const focusable = 'button:not(:disabled), [href], input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

function useFocus(panel: RefObject<HTMLElement | null>): (event: KeyboardEvent<HTMLElement>) => void {
  const [before] = useState(focusBefore);
  useLayoutEffect(() => {
    const element = panel.current;
    if (element === null) return;
    focusComesFrom(element, before);
    if (!element.contains(document.activeElement)) element.focus({ preventScroll: true });
    return () => {
      if (!(touchFirst() && before?.matches(typed) === true)) window.setTimeout(() => focusBack(before), 0);
    };
  }, [panel, before]);
  return (event) => {
    if (event.key !== 'Tab') return;
    const list = [...event.currentTarget.querySelectorAll<HTMLElement>(focusable)].filter((item) => item.offsetParent !== null);
    const active = document.activeElement;
    const edge = event.shiftKey ? list[0] : list.at(-1);
    if (edge === undefined || (active !== edge && active !== event.currentTarget)) return;
    event.preventDefault();
    (event.shiftKey ? list.at(-1) : list[0])?.focus();
  };
}

const stop = (event: SyntheticEvent): void => event.stopPropagation();

function SheetHead({ title, icon, name, onIcon }: { title: ReactNode; icon?: 'x' | 'right'; name?: string; onIcon?(): void }) {
  return (
    <header className="sheet-head">
      {icon !== undefined && (
        <button type="button" aria-label={name} onClick={onIcon} className="sheet-head-button">
          <Icon name={icon} className={`size-5 ${icon === 'right' ? '-scale-x-100' : ''}`} />
        </button>
      )}
      <h2 className={`min-w-0 flex-1 text-lg font-semibold ${icon === undefined ? 'line-clamp-3 [overflow-wrap:anywhere]' : 'truncate'}`}>{title}</h2>
    </header>
  );
}

export function Sheet({ label, title, onClose, full = false, footer, children }: SheetProps) {
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const [body, setBody] = useState<HTMLDivElement | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  usePopup(onClose, undefined, onClose, null, 'cover');
  usePull(root, panel, close, full);
  useLeave(root);
  const trap = useFocus(panel);
  const outside = (): void => {
    if (!document.documentElement.hasAttribute('data-keyboard')) return onClose();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };
  const link = useMemo<SheetLink | null>(() => (body === null ? null : { body, close: () => close.current() }), [body]);
  return createPortal(
    <div ref={root} data-testid="sheet" data-full={full || undefined} onClick={stop} onAuxClick={stop} onMouseDown={stop} onPointerDown={stop} onContextMenu={stop} onInput={stop} className="sheet no-drag">
      <div data-testid="sheet-scrim" onClick={outside} className="sheet-scrim" />
      <section ref={panel} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onKeyDown={trap} className="sheet-panel">
        {!full && <span aria-hidden="true" className="sheet-grab" />}
        <div ref={setBody} className="sheet-body">
          <div className="sheet-page">
            {full ? <SheetHead title={title ?? label} icon="x" name="Close" onIcon={onClose} /> : title !== undefined && <SheetHead title={title} />}
            <div className="sheet-scroll">
              <SheetContext value={link}>
                <PageBack value={null}>{children}</PageBack>
              </SheetContext>
            </div>
            {footer !== undefined && <footer className="sheet-foot">{footer}</footer>}
          </div>
        </div>
      </section>
    </div>,
    document.body,
  );
}

export function SheetPage({ title, onBack, children }: { title: ReactNode; onBack(): void; children: ReactNode }) {
  const sheet = use(SheetContext);
  usePopup(sheet === null ? null : onBack, undefined, onBack, null, 'cover');
  if (sheet === null) return null;
  return createPortal(
    <div data-testid="sheet-page" className="sheet-page">
      <SheetHead title={title} icon="right" name="Back" onIcon={onBack} />
      <div className="sheet-scroll">
        <PageBack value={onBack}>{children}</PageBack>
      </div>
    </div>,
    sheet.body,
  );
}

export function SheetRow({ icon, label, detail, value, checked, toggle = false, danger = false, off = false, stay = false, role, onSelect, children }: SheetRowProps) {
  const [open, setOpen] = useState(false);
  const back = use(PageBack);
  const closed = off !== false && off !== null;
  const reason = typeof off === 'string' && off !== '' ? off : undefined;
  const second = reason ?? detail;
  return (
    <>
      <button
        type="button"
        {...(toggle && role === undefined ? { role: 'switch', 'aria-checked': checked === true } : role === 'option' ? { role, 'aria-selected': checked === true } : role === 'menuitemcheckbox' ? { role, 'aria-checked': checked === true } : { ...(role === undefined ? {} : { role }), ...(checked === undefined ? {} : { 'aria-pressed': checked }) })}
        aria-disabled={closed || undefined}
        aria-haspopup={children === undefined ? undefined : 'dialog'}
        aria-expanded={children === undefined ? undefined : open}
        data-danger={danger || undefined}
        onClick={() => {
          if (closed) return;
          if (children !== undefined) return setOpen(true);
          onSelect?.();
          if (!stay && !toggle) back?.();
        }}
        className="sheet-row"
      >
        {icon !== undefined && <span className="sheet-icon">{icon}</span>}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
          {second !== undefined && second !== null && <span className="min-w-0 text-sm [overflow-wrap:anywhere] text-faint">{typeof second === 'string' ? <PathText text={second} /> : second}</span>}
        </span>
        {value !== undefined && value !== null && <span className="max-w-[55%] min-w-0 truncate font-mono text-xs text-faint">{value}</span>}
        {toggle ? <span aria-hidden="true" data-on={checked === true || undefined} className="switch-mark" /> : checked === true && <Icon name="check" className="size-4.5 flex-none text-acc" />}
        {children !== undefined && <Icon name="right" className="size-4 flex-none text-faint" />}
      </button>
      {open && children !== undefined && (
        <SheetPage title={label} onBack={() => setOpen(false)}>
          {children}
        </SheetPage>
      )}
    </>
  );
}
