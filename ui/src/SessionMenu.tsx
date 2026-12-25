import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent as PointerMove, type ReactNode, type RefObject } from 'react';
import type { MenuEntry } from '@harness/extension-api';
import type { ListedSession, SessionMarks } from '@harness/protocol/sessions';
import type { WordCounts } from '@harness/protocol/usage';
import type { MenuItem } from './sessionMenu.ts';
import { KeyHint, useKeyPart, type KeyHandlers } from './keys.tsx';
import { ago, fullTime, stamp } from '@harness/protocol/when';
import { originNames, rowName } from './sidebarView.ts';
import type { Starter } from './startedBy.ts';
import { focusBack, focusBefore, focusComesFrom, useCloseOnLeave, useInside, zoomOf } from './float.ts';
import { onLayerAbove, usePopup, watchPopups } from './popups.ts';
import { Spinner } from './Spinner.tsx';
import { useLate } from './Wait.tsx';
import { Wait } from './Wait.tsx';
import { Dialog } from './Dialog.tsx';
import { PathText } from './PathText.tsx';
import { CopyButton } from './chat/CopyButton.tsx';
import { withIcons } from './compact/menuIcons.tsx';
import { MenuRows } from './compact/MenuRows.tsx';
import { usePhone } from './compact/mode.ts';
import { Sheet } from './compact/Sheet.tsx';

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

const clickKinds = ['mousedown', 'mouseup', 'click', 'dblclick'] as const;

function skipSecondClick(): void {
  const skip = (event: MouseEvent): void => {
    if (event.detail > 1) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    for (const kind of clickKinds) window.removeEventListener(kind, skip, true);
  };
  for (const kind of clickKinds) window.addEventListener(kind, skip, true);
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
      if (event.detail > 1 || (modal && typed.current)) return;
      const target = event.target as Node;
      if (!box.current?.contains(target) && !opener?.current?.contains(target) && !onLayerAbove(target, [box.current])) onClose();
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

export type ShownItem = MenuItem & { hint?: string; row?: ReactNode; heading?: boolean; icon?: ReactNode; icons?: ShownItem[]; groups?: ShownItem[][]; panel?: ReactNode };

export function entryItem(entry: MenuEntry): ShownItem {
  return {
    id: entry.id,
    label: entry.label,
    ...(entry.off === undefined ? {} : { off: entry.off }),
    ...(entry.checked === undefined ? {} : { checked: entry.checked }),
    ...(entry.toggle === true ? { toggle: true } : {}),
    ...(entry.value === undefined ? {} : { value: entry.value }),
    ...(entry.danger === true ? { danger: true } : {}),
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

export const subOf = (item: ShownItem): ShownItem[][] | undefined => item.groups ?? (item.items === undefined ? (item.panel === undefined ? undefined : []) : [item.items]);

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

type Picker = { pick(item: ShownItem, key: string, ctrlKey: boolean): void; busy: string | null; late: boolean; problem: { id: string; text: string } | null };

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
      {item.panel ?? <MenuItems groups={subOf(item) ?? []} path={`${path}/${item.id}`} picker={picker} />}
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
          if (event.detail > 1) return;
          if (event.detail === 1) skipSecondClick();
          if (sub === undefined || item.clickRuns === true) return void picker.pick(item, key, event.ctrlKey);
          if (item.off !== undefined) return;
          window.clearTimeout(timer.current);
          setOpen({ id: item.id, focus: event.detail === 0 });
        }}
        className={`${className} ${item.off !== undefined ? 'text-muted opacity-45' : item.icon === undefined ? `${item.danger === true ? 'text-red' : 'text-text'} focus:bg-hover aria-expanded:bg-hover` : `${item.checked === true ? 'text-acc2' : 'text-muted hover:text-text'} focus:bg-hover`} outline-none`}
      >
        {item.icon ?? <span className="min-w-0 truncate">{item.value === undefined ? item.label : `${item.label}: ${item.value}`}</span>}
        {item.hint !== undefined && (
          <span aria-hidden="true">
            <KeyHint action={item.hint} />
          </span>
        )}
        {picker.busy === key && picker.late && <Spinner />}
        {item.checked === true && item.icon === undefined && <span aria-hidden="true" className="text-acc2">✓</span>}
        {sub !== undefined && <span aria-hidden="true" className="text-muted">▸</span>}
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
                  <div className="truncate px-2.5 pt-1 pb-0.5 text-sm text-faint">{item.label}</div>
                ) : item.icons !== undefined ? (
                  <div role="group" aria-label={item.label} className="flex items-center gap-0.5 px-1.5 py-0.5">
                    {item.icons.map((icon) => (
                      <Fragment key={icon.id}>{button(icon, 'flex size-7 items-center justify-center rounded-[3px]')}</Fragment>
                    ))}
                  </div>
                ) : (
                  button(item, 'flex flex-none items-center justify-between gap-6 rounded-[3px] py-[3px] pr-2.5 pl-2.5 text-left whitespace-nowrap [@media(pointer:coarse)]:py-2')
                )}
                {picker.problem?.id === `${path}/${item.id}` && (
                  <p role="alert" className="px-2.5 pb-1.5 text-sm whitespace-normal text-red">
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

function stillItem(first: ShownItem, now: ShownItem | undefined): ShownItem {
  if (now === undefined || now.label !== first.label) return first;
  const items = first.items === undefined || now.items === undefined ? undefined : stillGroups([first.items], [now.items])[0];
  return { ...now, ...(items === undefined ? {} : { items }), ...(first.groups === undefined || now.groups === undefined ? {} : { groups: stillGroups(first.groups, now.groups) }) };
}

export function stillGroups(first: ShownItem[][], now: ShownItem[][]): ShownItem[][] {
  if (now.flat().some((item) => item.row !== undefined)) return now;
  const byId = new Map(now.flat().map((item) => [item.id, item]));
  return first.map((group) => group.map((item) => stillItem(item, byId.get(item.id))));
}

const modalCount = (): number => document.querySelectorAll('[aria-modal="true"]').length;

type MenuProps = { groups: ShownItem[][]; at: { x: number; y: number }; onClose(): void; label?: string; title?: string | undefined };

export function SessionMenu({ label = 'Session menu', title, ...menu }: MenuProps) {
  if (!usePhone()) return <FloatingMenu label={label} {...menu} />;
  const [first = [], ...others] = menu.groups;
  const head = title === undefined && first[0]?.heading === true ? first[0].label : undefined;
  const name = title ?? head;
  return (
    <Sheet label={label} {...(name === undefined ? {} : { title: name })} onClose={menu.onClose}>
      <MenuRows groups={withIcons(head === undefined ? menu.groups : [first.slice(1), ...others])} onDone={menu.onClose} label={label} />
    </Sheet>
  );
}

function FloatingMenu({ groups: live, at, onClose, label }: MenuProps) {
  const { box, ref } = useDismiss(onClose, { keys: menuTreeKeys });
  const [used, setUsed] = useState<Pick<MenuProps, 'at' | 'groups'> | null>(null);
  const groups = used?.at === at ? stillGroups(used.groups, live) : live;
  const settle = (): void => {
    if (used?.at !== at) setUsed({ at, groups: live });
  };
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const late = useLate(busy);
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
      onMouseMove={settle}
      onKeyDown={(event) => {
        settle();
        typeAhead(event);
      }}
      style={{ left: at.x, top: at.y, ...(covered && problem === null ? { visibility: 'hidden' } : {}) }}
      className="unzoom fixed z-50 flex max-h-[80vh] max-w-[480px] min-w-[260px] flex-col rounded-[3px] border border-line2 bg-raised p-1 text-base shadow-[var(--shadow-float)]"
    >
      <MenuItems groups={groups} path="" picker={{ pick: (item, key, ctrlKey) => void pick(item, key, ctrlKey), busy, late, problem }} />
    </div>
  );
}

const timeOf = (time: number | null, now?: number): ReactNode => (time === null ? 'unknown' : <span title={fullTime(time)}>{`${stamp(time)}${now === undefined ? '' : now - time < 60_000 ? ' (now)' : ` (${ago(time, now)} ago)`}`}</span>);

const whole = (count: number): string => count.toLocaleString('en-US');

export function wordsText(words: WordCounts): string {
  const row = (name: string, count: { words: number; chars: number }): string => `${name}: ${whole(count.words)}\u00a0word${count.words === 1 ? '' : 's'}, ${whole(count.chars)}\u00a0character${count.chars === 1 ? '' : 's'}`;
  return [row('You', words.you), row('Claude', words.claude), row('Total', { words: words.you.words + words.claude.words, chars: words.you.chars + words.claude.chars })].join('\n');
}

function Copied({ text, label }: { text: string; label: string }) {
  return (
    <span className="copied flex items-start justify-between gap-2">
      <span className="min-w-0 font-mono text-sm [overflow-wrap:anywhere]">
        <PathText text={text} />
      </span>
      <CopyButton text={text} label={label} className="reach flex-none" />
    </span>
  );
}

function StarterFact({ starter: { opens, who }, onOpen }: { starter: Starter; onOpen(sessionId: string): void }) {
  const text = `${who[0]?.toUpperCase()}${who.slice(1)}`;
  if (opens === null) return text;
  return (
    <button type="button" title="Open that Session" onClick={() => onOpen(opens)} className="text-left text-acc2 hover:underline">
      {text}
    </button>
  );
}

export function SessionInfo({ session, now, words, size = null, marks, starter = null, onOpen = () => {}, onClose }: { session: ListedSession; now: number; words: WordCounts | string | null; size?: string | null; marks?: SessionMarks | undefined; starter?: Starter | null; onOpen?(sessionId: string): void; onClose(): void }) {
  const marked = [...(marks?.pinned === true ? ['Pinned'] : []), ...(marks?.unimportant === true ? ['Unimportant'] : []), ...(marks?.archived === true ? ['Archived'] : []), ...(marks?.muted === true ? ['Muted'] : [])];
  const facts: Array<[string, ReactNode]> = [
    ['Project', session.project?.name ?? 'No Project'],
    ['Created', timeOf(session.created)],
    ['Last activity', timeOf(session.lastActivity, now)],
    ['Messages', whole(session.length)],
    ['Words', <div key="words" className="min-h-[4.65em]">{words === null ? <Wait text="Counting the words…" /> : typeof words === 'string' ? words : wordsText(words)}</div>],
    ['Size', size ?? <Wait text="Reading the size…" />],
    ...(marked.length === 0 ? [] : [['Marks', marked.join(', ')] satisfies [string, ReactNode]]),
    ['Started in', session.origin === 'app' ? 'Claude app' : originNames[session.origin]],
    ...(starter === null ? [] : [['Started by', <StarterFact key="starter" starter={starter} onOpen={onOpen} />] satisfies [string, ReactNode]]),
    ['Device', session.device ?? 'This PC'],
    ...(session.imported == null ? [] : [['Imported', <Fragment key="imported">{timeOf(session.imported.at)} from {session.imported.file}</Fragment>] satisfies [string, ReactNode]]),
    ['Session ID', <Copied key="id" text={session.sessionId} label="Copy the Session ID" />],
    ['Folder', session.folder === null ? 'unknown' : <Copied key="folder" text={session.folder} label="Copy the folder" />],
    ['Transcript', session.file === '' ? 'unknown' : <Copied key="file" text={session.file} label="Copy the transcript path" />],
  ];
  return (
    <Dialog
      title={rowName(session)}
      label="Session info"
      onClose={onClose}
      footer={
        <button type="button" autoFocus onClick={onClose} className="btn btn-secondary">
          Close
        </button>
      }
    >
      <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-1.5 text-base">
        {facts.map(([label, value]) => (
          <Fragment key={label}>
            <dt className="text-muted">{label}</dt>
            <dd className="min-w-0 break-words whitespace-pre-line tabular-nums">{value}</dd>
          </Fragment>
        ))}
      </dl>
    </Dialog>
  );
}
