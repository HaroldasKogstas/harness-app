import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent as PointerMove, type ReactNode, type RefObject } from 'react';
import type { MenuEntry } from '@harness/extension-api';
import type { ListedSession, SessionMarks } from '@harness/protocol/sessions';
import type { WordCounts } from '@harness/protocol/usage';
import type { MenuItem } from './sessionMenu.ts';
import { KeyHint, useKeyPart, type KeyHandlers } from './keys.tsx';
import { ago, fullTime, stamp } from '@harness/protocol/when';
import { originNames, rowName } from './sidebarView.ts';
import { focusBack, focusBefore, focusComesFrom, useCloseOnLeave, useInside, zoomOf } from './float.ts';
import { usePopup, watchPopups } from './popups.ts';
import { Spinner } from './Spinner.tsx';
import { Wait } from './Wait.tsx';

const focusable = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

const itemsOf = (menu: Element | null): HTMLElement[] => [...(menu?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])') ?? [])].filter((item) => item.closest('[role="menu"]') === menu);

const moveIn =
  (to: (index: number, count: number) => number) =>
  (event: Event): boolean | void => {
    const target = event.target instanceof HTMLElement ? event.target : null;
    const items = itemsOf(target?.closest('[role="menu"]') ?? null);
    if (target === null || items.length === 0) return false;
    items[to(items.indexOf(target), items.length)]?.focus();
  };

export const menuKeys: KeyHandlers = {
  'menu.up': moveIn((index, count) => (index <= 0 ? count - 1 : index - 1)),
  'menu.down': moveIn((index, count) => (index + 1) % count),
  'menu.first': (event) => (event.target instanceof HTMLInputElement ? false : moveIn(() => 0)(event)),
  'menu.last': (event) => (event.target instanceof HTMLInputElement ? false : moveIn((_index, count) => count - 1)(event)),
};

export function typeAhead(event: KeyboardEvent<HTMLElement>): void {
  if (event.key.length !== 1 || event.ctrlKey || event.altKey || event.metaKey || event.key.trim() === '' || event.target instanceof HTMLInputElement) return;
  const items = itemsOf(event.target instanceof Element ? event.target.closest('[role="menu"]') : event.currentTarget);
  const at = items.indexOf(document.activeElement as HTMLElement);
  const letter = event.key.toLowerCase();
  [...items.slice(at + 1), ...items.slice(0, at + 1)].find((item) => item.textContent?.trim().toLowerCase().startsWith(letter))?.focus();
}

export function useDismiss(onClose: () => void, { opener, keys: more = {}, modal = false }: { opener?: RefObject<HTMLElement | null>; keys?: KeyHandlers; modal?: boolean } = {}) {
  const box = useRef<HTMLDivElement | null>(null);
  const [before] = useState(focusBefore);
  const keys = useKeyPart('Menu', { 'menu.close': onClose, ...more });
  usePopup(onClose);
  const typed = useRef(false);
  useEffect(() => {
    const element = box.current;
    const mark = (): void => {
      typed.current = true;
    };
    element?.addEventListener('input', mark);
    return () => element?.removeEventListener('input', mark);
  }, []);
  useEffect(() => {
    const away = (event: MouseEvent): void => {
      if (modal && typed.current) return;
      if (!box.current?.contains(event.target as Node) && !opener?.current?.contains(event.target as Node)) onClose();
    };
    window.addEventListener('mousedown', away);
    return () => window.removeEventListener('mousedown', away);
  }, [onClose, opener, modal]);
  useEffect(() => {
    const element = box.current;
    if (element !== null && !element.contains(document.activeElement)) {
      const first = element.querySelector<HTMLElement>(focusable);
      if (first === null) {
        element.tabIndex = -1;
        element.style.outline = 'none';
      }
      (first ?? element).focus();
    }
    return () => focusBack(before);
  }, [before]);
  useEffect(() => {
    const element = box.current;
    if (!modal || element === null) return;
    const trap = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Tab') return;
      const list = [...element.querySelectorAll<HTMLElement>(focusable)];
      const edge = event.shiftKey ? list[0] : list.at(-1);
      if (edge === undefined || (document.activeElement !== edge && element.contains(document.activeElement))) return;
      event.preventDefault();
      (event.shiftKey ? list.at(-1) : list[0])?.focus();
    };
    element.addEventListener('keydown', trap);
    return () => element.removeEventListener('keydown', trap);
  }, [modal]);
  const ref = useCallback(
    (element: HTMLDivElement | null) => {
      box.current = element;
      if (element !== null) focusComesFrom(element, before);
      return keys(element);
    },
    [keys, before],
  );
  return { box, ref };
}

type ShownItem = MenuItem & { hint?: string; row?: ReactNode; heading?: boolean; icon?: ReactNode; icons?: ShownItem[]; groups?: ShownItem[][] };

export function entryItem(entry: MenuEntry): ShownItem {
  return {
    id: entry.id,
    label: entry.label,
    ...(entry.off === undefined ? {} : { off: entry.off }),
    ...(entry.checked === undefined ? {} : { checked: entry.checked }),
    ...(entry.hint === undefined ? {} : { hint: entry.hint }),
    ...(entry.heading === true ? { heading: true } : {}),
    ...(entry.icon === undefined ? {} : { icon: entry.icon }),
    ...(entry.icons === undefined ? {} : { icons: entry.icons.map(entryItem) }),
    ...(entry.items === undefined ? {} : { items: entry.items.map(entryItem) }),
    ...(entry.groups === undefined ? {} : { groups: entry.groups.map((group) => group.map(entryItem)) }),
    run: () => {
      const result = entry.run?.();
      return result instanceof Promise ? result.then(() => null, (error: unknown) => (error instanceof Error ? error.message : String(error))) : null;
    },
  };
}

const subOf = (item: ShownItem): ShownItem[][] | undefined => item.groups ?? (item.items === undefined ? undefined : [item.items]);

const edge = 4;

const backs = new WeakMap<Element, () => void>();

const menuTreeKeys: KeyHandlers = {
  ...menuKeys,
  'menu.open': (event) => {
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target?.getAttribute('aria-haspopup') !== 'menu' || target.getAttribute('aria-disabled') === 'true') return false;
    target.click();
  },
  'menu.back': (event) => {
    const panel = event.target instanceof Element ? event.target.closest('[role="menu"]') : null;
    const back = panel === null ? undefined : backs.get(panel);
    if (back === undefined) return false;
    back();
  },
};

function placeSub(element: HTMLElement, opener: HTMLElement): void {
  const panel = element.parentElement;
  if (panel === null) return;
  const zoom = zoomOf(element);
  element.style.maxHeight = `${(window.innerHeight - 2 * edge) / zoom}px`;
  const outer = panel.getBoundingClientRect();
  const row = opener.getBoundingClientRect();
  const box = element.getBoundingClientRect();
  const right = window.innerWidth - edge - outer.right;
  const left = outer.left - edge;
  const x = box.width <= right || right >= left ? Math.max(edge, Math.min(outer.right - 2, window.innerWidth - edge - box.width)) : Math.max(edge, outer.left + 2 - box.width);
  const y = Math.max(edge, Math.min(row.top - 5, window.innerHeight - edge - box.height));
  element.style.left = `${(x - outer.left) / zoom}px`;
  element.style.top = `${(y - outer.top) / zoom}px`;
}

type Picker = { pick(item: ShownItem, key: string, ctrlKey: boolean): void; busy: string | null; problem: { id: string; text: string } | null };

function SubMenu({ item, path, picker, focus, opener, onClose, onEnter }: { item: ShownItem; path: string; picker: Picker; focus: boolean; opener(): HTMLElement | null; onClose(): void; onEnter(): void }) {
  const box = useRef<HTMLDivElement | null>(null);
  const close = useCallback(() => {
    if (box.current?.contains(document.activeElement) === true) opener()?.focus();
    onClose();
  }, [opener, onClose]);
  usePopup(close);
  useLayoutEffect(() => {
    const element = box.current;
    const from = opener();
    if (element === null) return;
    backs.set(element, close);
    if (from !== null) placeSub(element, from);
    return () => void backs.delete(element);
  }, [close, opener]);
  useEffect(() => {
    if (focus) itemsOf(box.current)[0]?.focus();
  }, [focus]);
  return (
    <div ref={box} role="menu" aria-label={item.label} onMouseEnter={onEnter} className="absolute top-0 left-full z-10 flex max-w-[480px] min-w-[220px] flex-col rounded-[3px] border border-line2 bg-raised p-1 shadow-[var(--shadow-float)]">
      <MenuItems groups={subOf(item) ?? []} path={`${path}/${item.id}`} picker={picker} />
    </div>
  );
}

function MenuItems({ groups, path, picker }: { groups: ShownItem[][]; path: string; picker: Picker }) {
  const [open, setOpen] = useState<{ id: string; focus: boolean } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const list = useRef<HTMLDivElement | null>(null);
  const under = useRef<string | null>(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const stay = useCallback(() => window.clearTimeout(timer.current), []);
  const shut = useCallback(() => setOpen(null), []);
  const later = (id: string | null, ms: number): void => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen((current) => (id === null ? null : current?.id === id ? current : { id, focus: false })), ms);
  };
  const shown = open === null ? undefined : groups.flat().find((item) => item.id === open.id);
  const openId = shown === undefined ? null : shown.id;
  const opener = useCallback(() => [...(list.current?.querySelectorAll<HTMLElement>('[data-item]') ?? [])].find((item) => item.dataset['item'] === openId) ?? null, [openId]);
  const towardSub = (event: PointerMove<HTMLElement>): boolean => {
    const sub = list.current?.nextElementSibling?.getBoundingClientRect();
    return sub !== undefined && (sub.left > event.clientX ? event.movementX > 0 : event.movementX < 0);
  };
  const button = (item: ShownItem, className = ''): ReactNode => {
    const key = `${path}/${item.id}`;
    const sub = subOf(item);
    return (
      <button
        type="button"
        data-item={item.id}
        role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
        aria-checked={item.checked}
        aria-disabled={item.off !== undefined}
        aria-haspopup={sub === undefined ? undefined : 'menu'}
        aria-expanded={sub === undefined ? undefined : item.id === openId}
        aria-busy={picker.busy === key || undefined}
        aria-label={item.icon === undefined ? undefined : item.label}
        title={item.off ?? (item.icon === undefined ? undefined : item.label)}
        onMouseLeave={() => {
          under.current = null;
        }}
        onMouseMove={(event) => {
          const heads = item.id !== openId && towardSub(event);
          if (!heads && !(document.activeElement instanceof HTMLInputElement)) event.currentTarget.focus({ preventScroll: true });
          if (under.current === item.id && !heads) return;
          under.current = item.id;
          if (sub !== undefined && item.off === undefined) later(item.id, openId === null ? 0 : 200);
          else if (openId !== null) later(null, 250);
        }}
        onClick={(event) => {
          if (sub === undefined || item.clickRuns === true) return void picker.pick(item, key, event.ctrlKey);
          if (item.off !== undefined) return;
          window.clearTimeout(timer.current);
          setOpen({ id: item.id, focus: event.detail === 0 });
        }}
        className={`${className} ${item.off !== undefined ? 'text-muted opacity-45' : item.icon === undefined ? 'text-text focus:bg-hover aria-expanded:bg-hover' : `${item.checked === true ? 'text-acc2' : 'text-muted hover:text-text'} focus:bg-hover`} outline-none`}
      >
        {item.icon ?? <span className="min-w-0 truncate">{item.label}</span>}
        {item.hint !== undefined && <KeyHint action={item.hint} />}
        {picker.busy === key && <Spinner />}
        {item.checked === true && item.icon === undefined && <span aria-hidden="true" className="text-acc2">✓</span>}
        {sub !== undefined && <span aria-hidden="true" className="text-faint">▸</span>}
      </button>
    );
  };
  return (
    <>
      <div ref={list} onScroll={shut} className="flex min-h-0 flex-col overflow-y-auto">
        {groups.map((group, index) => (
          <Fragment key={group[0]?.id ?? index}>
            {index > 0 && <div role="separator" className="my-1 h-px flex-none bg-line [@media(max-height:720px)]:my-0.5" />}
            {group.map((item) => (
              <Fragment key={item.id}>
                {item.row !== undefined ? (
                  item.row
                ) : item.heading === true ? (
                  <div className="truncate px-2.5 pt-1 pb-0.5 text-[12px] text-faint">{item.label}</div>
                ) : item.icons !== undefined ? (
                  <div role="group" aria-label={item.label} className="flex items-center gap-0.5 px-1.5 py-0.5">
                    {item.icons.map((icon) => (
                      <Fragment key={icon.id}>{button(icon, 'flex size-7 items-center justify-center rounded-[3px]')}</Fragment>
                    ))}
                  </div>
                ) : (
                  button(item, 'flex flex-none items-center justify-between gap-6 rounded-[3px] py-1.5 pr-2.5 pl-2.5 text-left whitespace-nowrap [@media(min-height:681px)_and_(max-height:720px)]:py-1 [@media(max-height:680px)]:py-[3px]')
                )}
                {picker.problem?.id === `${path}/${item.id}` && (
                  <p role="alert" className="px-2.5 pb-1.5 text-[12px] whitespace-normal text-red">
                    {picker.problem.text}
                  </p>
                )}
              </Fragment>
            ))}
          </Fragment>
        ))}
      </div>
      {shown !== undefined && open !== null && <SubMenu key={shown.id} item={shown} path={path} picker={picker} focus={open.focus} opener={opener} onClose={shut} onEnter={stay} />}
    </>
  );
}

const modalCount = (): number => document.querySelectorAll('[aria-modal="true"]').length;

export function SessionMenu({ groups, at, onClose, label = 'Session menu' }: { groups: Array<Array<MenuItem & { hint?: string; row?: ReactNode }>>; at: { x: number; y: number }; onClose(): void; label?: string }) {
  const { box, ref } = useDismiss(onClose, { keys: menuTreeKeys });
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [modals] = useState(modalCount);
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    setBusy(null);
    setCovered(false);
  }, [at]);
  useEffect(() => {
    if (busy === null) return;
    const look = (): void => {
      if (modalCount() > modals) setCovered(true);
    };
    look();
    return watchPopups(look);
  }, [busy, modals]);
  useInside(box, at);
  useCloseOnLeave(box, onClose);
  useEffect(() => itemsOf(box.current)[0]?.focus(), [box]);

  async function pick(item: ShownItem, key: string, ctrlKey: boolean): Promise<void> {
    if (item.off !== undefined || busy !== null) return;
    const running = item.run({ ctrlKey });
    if (running !== null) setBusy(key);
    const result = running === null ? null : await running;
    setBusy(null);
    if (result === null) onClose();
    else setProblem({ id: key, text: result });
  }

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      onKeyDown={typeAhead}
      style={{ left: at.x, top: at.y, ...(covered && problem === null ? { visibility: 'hidden' } : {}) }}
      className="unzoom fixed z-50 flex max-h-[80vh] max-w-[480px] min-w-[260px] flex-col rounded-[3px] border border-line2 bg-raised p-1 text-[13px] shadow-[var(--shadow-float)]"
    >
      <MenuItems groups={groups} path="" picker={{ pick: (item, key, ctrlKey) => void pick(item, key, ctrlKey), busy, problem }} />
    </div>
  );
}

const timeOf = (time: number | null, now?: number): ReactNode => (time === null ? 'unknown' : <span title={fullTime(time)}>{`${stamp(time)}${now === undefined ? '' : now - time < 60_000 ? ' (now)' : ` (${ago(time, now)} ago)`}`}</span>);

const whole = (count: number): string => count.toLocaleString('en-US');

export function wordsText(words: WordCounts): string {
  const row = (name: string, count: { words: number; chars: number }): string => `${name}: ${whole(count.words)} words, ${whole(count.chars)} characters`;
  return [row('You', words.you), row('Claude', words.claude), row('Total', { words: words.you.words + words.claude.words, chars: words.you.chars + words.claude.chars })].join('\n');
}

export function SessionInfo({ session, now, words, size = null, marks, onClose }: { session: ListedSession; now: number; words: WordCounts | string | null; size?: string | null; marks?: SessionMarks | undefined; onClose(): void }) {
  const { ref } = useDismiss(onClose, { modal: true });
  const marked = [...(marks?.pinned === true ? ['Pinned'] : []), ...(marks?.unimportant === true ? ['Unimportant'] : []), ...(marks?.archived === true ? ['Archived'] : [])];
  const facts: Array<[string, ReactNode]> = [
    ['Session ID', session.sessionId],
    ['Origin', originNames[session.origin]],
    ['Device', session.device ?? 'This PC'],
    ['Project', session.project?.name ?? 'No Project'],
    ['Folder', session.folder ?? 'unknown'],
    ['Transcript', session.file === '' ? 'unknown' : session.file],
    ['Created', timeOf(session.created)],
    ['Last activity', timeOf(session.lastActivity, now)],
    ...(session.imported == null ? [] : [['Imported', <Fragment key="imported">{timeOf(session.imported.at)} from {session.imported.file}</Fragment>] satisfies [string, ReactNode]]),
    ...(marked.length === 0 ? [] : [['Marks', marked.join(', ')] satisfies [string, ReactNode]]),
    ['Messages', whole(session.length)],
    ['Words', words === null ? <Wait text="Counting the words…" className="font-sans" /> : typeof words === 'string' ? words : wordsText(words)],
    ['Size', size ?? <Wait text="Reading the size…" className="font-sans" />],
  ];
  return (
    <div className="no-drag fixed inset-0 z-50 grid place-items-center bg-field">
      <div ref={ref} role="dialog" aria-modal="true" aria-label="Session info" className="pane flex w-[560px] flex-col gap-3 p-4">
        <h2 className="text-[14px] font-semibold">{rowName(session)}</h2>
        <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-1.5 text-[12.5px]">
          {facts.map(([label, value]) => (
            <Fragment key={label}>
              <dt className="text-muted">{label}</dt>
              <dd className="break-all font-mono whitespace-pre-line">{value}</dd>
            </Fragment>
          ))}
        </dl>
        <button type="button" autoFocus onClick={onClose} className="btn btn-secondary self-end">
          Close
        </button>
      </div>
    </div>
  );
}
