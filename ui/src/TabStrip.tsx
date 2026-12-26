import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { RenameField } from './RenameField.tsx';
import { terminalPageOf, type Tab, type TabsState } from '@harness/protocol/tabs';
import type { TabDesign } from '@harness/protocol/settings';
import { isSlot, sameTarget, type GroupTarget } from '@harness/protocol/tab-groups';
import { bridge } from './bridge.ts';
import { Icon } from './icons.tsx';
import { menuKeys, typeAhead, useDismiss } from './SessionMenu.tsx';
import { useCloseOnLeave, useInside } from './float.ts';

export type TabLabel = { project: string | null; name: string; longName?: string; worktree?: string };

export function worktreeTail(project: string, worktree: string): string {
  const rest = worktree.slice(project.length);
  const tail = rest.replace(/^[-_. ]+/, '');
  return worktree.toLowerCase().startsWith(project.toLowerCase()) && tail !== '' && tail !== rest ? tail : worktree;
}

export const tabHover = (label: TabLabel, state: readonly string[] = []): string =>
  [
    label.longName ?? label.name,
    ...(label.project === null ? [] : [label.worktree === undefined ? label.project : `${label.project} · ${label.worktree}`]),
    ...(state.length === 0 ? [] : [state.join(' · ')]),
  ].join('\n');

function ProjectLine({ label, className }: { label: TabLabel; className: string }) {
  if (label.project === null) return null;
  if (label.worktree === undefined) return <small className={`${className} truncate`}>{label.project}</small>;
  return (
    <small className={className}>
      <span className="flex min-w-0">
        <span className="min-w-0 truncate">{label.project}</span>
        <span aria-hidden="true" className="mx-1 flex-none opacity-60">
          ·
        </span>
        <span data-testid="tab-worktree" className="max-w-full min-w-0 flex-none truncate">
          {worktreeTail(label.project, label.worktree)}
        </span>
      </span>
    </small>
  );
}

export type TabMarks = { dot?: ReactNode; from?: ReactNode; icons?: ReactNode; warm?: ReactNode; lit?: ReactNode; words?: readonly string[] };

export const showsLive = (marks: TabMarks): boolean => marks.dot != null;

export type TabForm = 'expanded' | 'squished';

const pressed = (event: { stopPropagation(): void; preventDefault(): void }): void => {
  event.stopPropagation();
  event.preventDefault();
};

export function tabForm(tabs: readonly { left: number; right: number }[], room: number): TabForm {
  const first = tabs[0];
  const last = tabs.at(-1);
  return first === undefined || last === undefined || last.right - first.left <= room + 1 ? 'expanded' : 'squished';
}

type More = { left: boolean; right: boolean };

export const moreOf = (row: { scrollLeft: number; clientWidth: number; scrollWidth: number }): More => ({ left: row.scrollLeft > 1, right: row.scrollLeft + row.clientWidth < row.scrollWidth - 1 });

function measureForm(row: HTMLElement): TabForm {
  row.setAttribute('data-measure', '');
  const tabs = [...row.querySelectorAll(':scope > .tab')].map((tab) => tab.getBoundingClientRect());
  const room = row.getBoundingClientRect().width;
  row.removeAttribute('data-measure');
  return tabForm(tabs, room);
}

const formKey = (row: HTMLElement): string =>
  [row.dataset.tabDesign, document.fonts?.status, row.clientWidth, row.parentElement?.parentElement?.clientWidth, ...[...row.querySelectorAll(':scope > .tab')].map((tab) => tab.innerHTML)].join('\n');

function hueOf(project: string): string {
  let hash = 0;
  for (const char of project) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return `var(--lane-${(hash % 8) + 1})`;
}

export function tabFrame({ active, focused, locked, label }: { active: boolean; focused: boolean; locked: boolean; label: TabLabel }) {
  const fill = active ? (focused ? 'var(--active)' : 'var(--raised)') : 'var(--hover)';
  return {
    'data-active': active || undefined,
    'data-locked': locked || undefined,
    'data-lines': label.project === null ? 1 : 2,
    style: { '--tab-fill': fill } as CSSProperties,
    className: `tab group relative h-[38px] max-w-max flex-[1_1_0px] cursor-default rounded-[3px] border text-left text-base ${active ? (focused ? 'edge text-text' : 'border-line2 bg-raised text-text') : 'border-line bg-glass text-muted'}`,
  };
}

export function TabFace({ label, marks, locked, editing = false, still = false, closeKey = 'Ctrl+W', onRename = () => {}, onLock = () => {}, onClose = () => {} }: { label: TabLabel; marks: TabMarks; locked: boolean; editing?: boolean; still?: boolean; closeKey?: string; onRename?(name: string | null): void; onLock?(): void; onClose?(): void }) {
  const Control = still ? 'span' : 'button';
  return (
    <>
      {label.project !== null && <span aria-hidden="true" className="tab-hue" style={{ background: hueOf(label.project) }} />}
      {marks.dot !== undefined && (
        <>
          <span aria-hidden="true" className="tab-edge" />
          <span className="tab-dot" data-idle={marks.dot === null || undefined}>
            {marks.dot ?? <span className="dot" />}
          </span>
        </>
      )}
      {(marks.from != null || marks.icons != null) && (
        <span data-testid="tab-icons" className="tab-marks">
          {marks.from}
          {marks.icons}
        </span>
      )}
      <ProjectLine label={label} className="tab-project font-mono text-xs leading-[1.4] text-faint" />
      {editing ? (
        <span className="tab-name flex items-center">
          <RenameField name={label.name} onDone={onRename} />
        </span>
      ) : (
        <span className="tab-name truncate text-left text-base leading-[1.4]">{label.name}</span>
      )}
      {(!editing || locked) && (
        <span className="tab-buttons">
          {!editing && marks.warm}
          <Control
            {...(still ? {} : { type: 'button' as const, tabIndex: -1, onClick: onLock, onMouseDown: pressed })}
            aria-label={locked ? 'Unlock Tab' : 'Lock Tab'}
            aria-pressed={locked}
            title={locked ? 'Unlock Tab: a Session or page opens in this Tab again' : 'Lock Tab: each Session or page opens in a new Tab'}
            data-testid="tab-lock-button"
            className="tab-lock"
          >
            <Icon name={locked ? 'lock' : 'unlock'} className="size-3" />
          </Control>
          {!editing && (
            <Control {...(still ? {} : { type: 'button' as const, tabIndex: -1, onClick: onClose, onMouseDown: pressed })} aria-label="Close Tab" title={`Close Tab (${closeKey})`} className="tab-close">
              <Icon name="x" className="size-3" />
            </Control>
          )}
        </span>
      )}
    </>
  );
}

type Props = {
  state: TabsState;
  labelOf(tab: Tab): TabLabel;
  stateOf?(tab: Tab): TabMarks;
  onActivate(tabId: string): void;
  onClose(tabId: string): void;
  onNew(): void;
  onNewMenu?(at: { x: number; y: number }): void;
  onReopen(closedId: string): void;
  onMenu?(tabId: string, at: { x: number; y: number }): void;
  editing?: string | null;
  onEdit?(tabId: string): void;
  onRename?(tabId: string, name: string | null): void;
  onLock?(tabId: string, locked: boolean): void;
  onDragOut?(tabId: string): void;
  onSaveWindow?(): void;
  group?: string;
  focused?: boolean;
  design?: TabDesign;
  onlyLive?: boolean;
};

export const tabDragType = 'application/x-harness-tab';

export const keepFocus = (event: { preventDefault(): void }): void => event.preventDefault();

const focusPage = (): void =>
  void setTimeout(() => {
    if (document.activeElement === document.body) document.querySelector<HTMLElement>('[data-group-focus="true"] [data-testid="page"]')?.focus();
  }, 0);

const dragType = tabDragType;

export const tabDrag: { id: string | null; foreign?: boolean; row?: boolean; width?: number; dropped?: boolean } = { id: null };

export const draggedTab = (event: { dataTransfer: DataTransfer | null }): string | null => (tabDrag.foreign === true ? event.dataTransfer?.getData(dragType) || null : tabDrag.id);

export type TabDrop = { tab: string; width: number; target: GroupTarget | null; landing?: boolean };

const landingMs = 1500;

let dropNow: TabDrop | null = null;

let landed: ReturnType<typeof setTimeout> | undefined;

const dropListeners = new Set<() => void>();

export const tabDrop = {
  get: (): TabDrop | null => dropNow,
  set(next: TabDrop | null): void {
    clearTimeout(landed);
    if (next?.landing === true) landed = setTimeout(() => tabDrop.set(null), landingMs);
    if (next === dropNow || (next !== null && dropNow !== null && next.tab === dropNow.tab && next.width === dropNow.width && next.landing === dropNow.landing && sameTarget(next.target, dropNow.target))) return;
    dropNow = next;
    for (const listener of dropListeners) listener();
  },
  subscribe(listener: () => void): () => void {
    dropListeners.add(listener);
    return () => dropListeners.delete(listener);
  },
};

export const useTabDrop = (): TabDrop | null => useSyncExternalStore(tabDrop.subscribe, tabDrop.get);

export function dragRegions(off: boolean): void {
  if (off) document.documentElement.dataset.tabDrag = '';
  else delete document.documentElement.dataset.tabDrag;
}

function tabDragStarted(): void {
  tabDrag.dropped = false;
  dragRegions(true);
  bridge()?.tabDrag?.(true);
}

function tabDragEnded(leaving: string | null): void {
  const width = tabDrag.width ?? 0;
  tabDrag.id = null;
  dragRegions(false);
  bridge()?.tabDrag?.(false);
  if (leaving !== null) tabDrop.set({ tab: leaving, width, target: null, landing: true });
  else if (tabDrop.get()?.landing !== true) tabDrop.set(null);
}

const rowMark = 'session:';

const rowWidth = 160;

export const sessionOfDrag = (dragged: string): string | null => (dragged.startsWith(rowMark) ? dragged.slice(rowMark.length) : null);

export function rowDragStarted(sessionId: string, tabId: string | undefined): void {
  tabDrag.id = tabId ?? `${rowMark}${sessionId}`;
  tabDrag.foreign = false;
  tabDrag.row = true;
  tabDrag.width = rowWidth;
  dragRegions(true);
}

export function rowDragEnded(): void {
  if (tabDrag.row !== true) return;
  tabDrag.id = null;
  tabDrag.row = false;
  dragRegions(false);
  if (tabDrop.get()?.landing !== true) tabDrop.set(null);
}

export function dragLost(): boolean {
  if (tabDrag.id === null || tabDrag.foreign === true) return false;
  if (tabDrag.row === true) rowDragEnded();
  else tabDragEnded(null);
  return true;
}

const hiddenTab: CSSProperties = { position: 'absolute', top: 0, left: 0, visibility: 'hidden', pointerEvents: 'none' };

const insideWindow = (event: { clientX: number; clientY: number }): boolean => event.clientX >= 0 && event.clientY >= 0 && event.clientX < window.innerWidth && event.clientY < window.innerHeight;

function Label({ label, projectTone, from }: { label: TabLabel; projectTone: string; from: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col text-left text-base leading-[1.4]">
      <ProjectLine label={label} className={`font-mono text-xs ${projectTone}`} />
      <span className="flex min-w-0 items-center gap-1.5">
        {from}
        <span className="truncate">{label.name}</span>
      </span>
    </span>
  );
}

function TabListMenu({ state, labelOf, stateOf, onActivate, onReopen, onSaveWindow, opener, onClose }: Pick<Props, 'state' | 'labelOf' | 'onActivate' | 'onReopen' | 'onSaveWindow'> & { stateOf(tab: Tab): TabMarks; opener: RefObject<HTMLElement | null>; onClose(): void }) {
  const { box, ref } = useDismiss(onClose, { opener, keys: menuKeys });
  useInside(box);
  useCloseOnLeave(box, onClose);
  useEffect(() => box.current?.querySelector<HTMLElement>('[data-active]')?.focus(), [box]);
  const item = (tab: Tab, closed: boolean, onPick: () => void) => {
    const active = !closed && tab.id === state.active;
    const marks = closed ? undefined : stateOf(tab);
    const label = labelOf(tab);
    return (
      <button
        key={tab.id}
        type="button"
        role="menuitem"
        title={tabHover(label, marks?.words)}
        data-closed={closed || undefined}
        data-active={active || undefined}
        onClick={() => {
          onClose();
          onPick();
        }}
        className={`group flex w-full items-center gap-2 rounded-[3px] px-2 py-1 outline-none ${active ? 'bg-tint text-text shadow-[inset_2px_0_0_var(--acc)] hover:bg-[var(--tint-hover)] focus:bg-[var(--tint-hover)]' : closed ? 'text-muted hover:bg-hover hover:text-text focus:bg-hover focus:text-text' : 'text-text hover:bg-hover focus:bg-hover'}`}
      >
        <span aria-hidden={closed || undefined} className={`flex w-3 flex-none justify-center ${closed ? 'text-faint group-hover:text-muted group-focus:text-muted' : ''}`}>
          {closed ? <Icon name="rewind" className="size-3" /> : marks?.dot}
        </span>
        <Label label={label} projectTone={active ? 'text-acc' : 'text-faint'} from={marks?.from} />
        {marks?.lit}
      </button>
    );
  };
  return (
    <div ref={ref} role="menu" aria-label="Tab list" onKeyDown={typeAhead} className="absolute top-[40px] right-0 z-50 flex w-[300px] flex-col overflow-hidden rounded-[3px] border border-line2 bg-raised shadow-[var(--shadow-float)]">
      <div className="flex max-h-[calc(100vh-110px)] min-h-0 flex-col gap-0.5 overflow-y-auto p-1">
        {state.tabs.map((tab) => item(tab, false, () => onActivate(tab.id)))}
        {state.closed.length > 0 && (
          <div role="group" aria-label="Closed Tabs" className="-mx-1 mt-1 -mb-1 flex flex-col gap-0.5 border-t border-line bg-well px-1 pb-1">
            <p className="type-module-title px-2 pt-2 pb-1 text-faint">Closed Tabs</p>
            {state.closed.map((tab) => item(tab, true, () => onReopen(tab.id)))}
          </div>
        )}
      </div>
      {onSaveWindow !== undefined && (
        <div className="flex-none border-t border-line p-1">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              onSaveWindow();
            }}
            className="flex w-full items-center rounded-[3px] px-2 py-1.5 text-left text-muted outline-none hover:bg-hover hover:text-text focus:bg-hover"
          >
            Save window as shortcut…
          </button>
        </div>
      )}
    </div>
  );
}

function TabList(props: Pick<Props, 'state' | 'labelOf' | 'onActivate' | 'onReopen' | 'onSaveWindow'> & { stateOf(tab: Tab): TabMarks }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  return (
    <div className="relative flex-none">
      <button ref={opener} type="button" aria-label="Tab list" title="All open Tabs and the closed Tabs" aria-expanded={open} onMouseDown={keepFocus} onClick={() => setOpen(!open)} className="no-drag strip-button">
        <Icon name="down" />
      </button>
      {open && <TabListMenu {...props} opener={opener} onClose={close} />}
    </div>
  );
}

export function TabFilterButton({ on, hidden, onChange }: { on: boolean; hidden: number; onChange(on: boolean): void }) {
  return (
    <button
      type="button"
      data-testid="tab-filter"
      aria-label="Only Tabs that work or are unread"
      title={on ? `Show all Tabs${hidden === 0 ? '' : ` (${hidden} hidden)`}` : 'Show only the Tabs that work, need you, or are unread'}
      aria-pressed={on}
      onMouseDown={keepFocus}
      onClick={() => onChange(!on)}
      className="btn btn-plain no-drag w-[var(--panel-button)] flex-none px-0"
    >
      <Icon name="funnel" className={`size-3.5 ${on ? 'text-acc' : ''}`} />
    </button>
  );
}

const stillMs = 10_000;

const keptMs = 700;

const widthsOf = (row: HTMLElement): Record<string, number> => Object.fromEntries([...row.querySelectorAll<HTMLElement>('[data-tab]')].map((tab) => [tab.dataset.tab ?? '', tab.getBoundingClientRect().width]));

const closeInset = (tab: HTMLElement): number => tab.getBoundingClientRect().right - (tab.querySelector('.tab-close') ?? tab).getBoundingClientRect().right;

export function TabStrip({ state, labelOf, stateOf = () => ({}), onActivate, onClose, onNew, onNewMenu, onReopen, onMenu = () => {}, editing = null, onEdit = () => {}, onRename = () => {}, onLock = () => {}, onDragOut = () => {}, onSaveWindow, group, focused = true, design = 'classic', onlyLive = false }: Props) {
  const row = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLSpanElement>(null);
  const [form, setForm] = useState<TabForm>('expanded');
  const [held, setHeld] = useState<{ id: string; width: number; form: TabForm; label: string } | null>(null);
  const [more, setMore] = useState<More>({ left: false, right: false });
  const [frozen, setFrozen] = useState<Readonly<Record<string, number>> | null>(null);
  const [follower, setFollower] = useState<string | undefined>(undefined);
  const still = useRef(false);
  still.current = frozen !== null;
  const rest = useRef<number>(undefined);
  const hold = (): void => {
    clearTimeout(rest.current);
    rest.current = window.setTimeout(() => setFrozen(null), stillMs);
    if (row.current !== null && !still.current && tabDrop.get() === null) setFrozen(widthsOf(row.current));
  };
  const release = (): void => {
    clearTimeout(rest.current);
    setFrozen(null);
  };
  useEffect(() => () => clearTimeout(rest.current), []);
  const [kept, setKept] = useState<ReadonlySet<string> | null>(null);
  const settle = useRef<number>(undefined);
  const shown = onlyLive ? state.tabs.filter((tab) => tab.id === state.active || tab.id === editing || (kept === null ? showsLive(stateOf(tab)) : kept.has(tab.id))) : state.tabs;
  const settleSoon = (): void => {
    clearTimeout(settle.current);
    settle.current = window.setTimeout(() => (tabDrag.id === null ? setKept(null) : settleSoon()), keptMs);
  };
  const keep = (): void => {
    if (!onlyLive) return;
    settleSoon();
    if (kept === null || shown.some((tab) => !kept.has(tab.id))) setKept(new Set(shown.map((tab) => tab.id)));
  };
  useEffect(() => () => clearTimeout(settle.current), []);
  const grew = frozen !== null && shown.some((tab) => frozen[tab.id] === undefined);
  if (grew) setFrozen(null);
  const drop = useTabDrop();
  const readMore = useCallback(() => {
    if (row.current === null) return;
    const next = moreOf(row.current);
    setMore((now) => (now.left === next.left && now.right === next.right ? now : next));
  }, []);
  const browsed = useRef(false);
  const showActive = useCallback(() => {
    if (!browsed.current && tabDrop.get() === null) row.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, []);
  const page = (direction: -1 | 1): void => {
    const element = row.current;
    browsed.current = true;
    element?.scrollBy({ left: direction * Math.max(120, element.clientWidth - 120), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  const closeByPointer = (tabId: string): void => {
    const tabs = [...(row.current?.querySelectorAll<HTMLElement>('[data-tab]') ?? [])];
    const at = tabs.findIndex((tab) => tab.dataset.tab === tabId);
    const [gone, next] = [tabs[at], tabs[at + 1]];
    const widths = row.current === null ? {} : widthsOf(row.current);
    setFrozen(gone === undefined || next === undefined ? null : { ...widths, [next.dataset.tab ?? '']: (widths[tabId] ?? 0) + closeInset(next) - closeInset(gone) });
    setFollower(next?.dataset.tab);
    onClose(tabId);
  };
  const measured = useRef('');
  const readForm = useCallback(() => {
    const element = row.current;
    if (element === null || tabDrop.get() !== null || still.current) return;
    const key = formKey(element);
    if (key === measured.current) return;
    measured.current = key;
    setForm(measureForm(element));
  }, []);
  useLayoutEffect(() => {
    readForm();
    readMore();
  });
  useEffect(() => {
    const element = row.current;
    if (element === null || typeof ResizeObserver === 'undefined') return;
    let width = element.clientWidth;
    const settle = (): void => {
      readForm();
      showActive();
      readMore();
    };
    const observer = new ResizeObserver(() => {
      if (element.clientWidth < width) browsed.current = false;
      width = element.clientWidth;
      settle();
    });
    observer.observe(element);
    const room = element.parentElement?.parentElement;
    if (room != null) observer.observe(room);
    void document.fonts?.ready.then(settle);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    browsed.current = false;
  }, [state.active]);
  const ids = shown.map((tab) => tab.id).join(' ');
  useEffect(() => {
    if (row.current === null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(showActive);
    for (const tab of row.current.querySelectorAll('[data-tab]')) observer.observe(tab);
    return () => observer.disconnect();
  }, [ids]);
  useEffect(showActive, [state.active, ids, form, drop === null]);
  const target = drop?.target ?? null;
  const slotAt = target !== null && isSlot(target) && (group === undefined || target.group === group) ? target.index : null;
  useLayoutEffect(() => {
    if (slotAt !== null) slot.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [slotAt]);
  const dropSlot = slotAt !== null && drop !== null && <span ref={slot} data-testid="tab-drop-slot" aria-hidden="true" className="h-[38px] min-w-12 flex-none rounded-[3px] border border-acc bg-acc/15" style={{ width: drop.width }} />;
  let others = 0;
  return (
    <>
      <div className="relative flex min-w-0">
      <div
        ref={row}
        role="tablist"
        aria-label="Tabs"
        tabIndex={-1}
        onWheel={(event) => {
          browsed.current = true;
          if (row.current !== null && event.deltaX === 0) row.current.scrollLeft += event.deltaY;
        }}
        onScroll={readMore}
        onPointerDown={keep}
        onPointerMove={() => {
          hold();
          keep();
        }}
        onMouseLeave={(event) => {
          release();
          if (event.buttons === 0) setKept(null);
        }}
        data-tab-strip={group ?? ''}
        data-tab-design={design}
        data-tab-form={form}
        className="no-scrollbar flex min-w-0 items-center gap-1.5 overflow-x-auto"
      >
        {shown.map((tab) => {
          const active = tab.id === state.active;
          const locked = tab.locked === true;
          const label = labelOf(tab);
          const marks = stateOf(tab);
          const moving = drop?.tab === tab.id;
          const before = !moving && others++ === slotAt;
          const frame = tabFrame({ active, focused, locked, label });
          const width = editing === tab.id ? undefined : (frozen?.[tab.id] ?? (held !== null && held.id === tab.id && held.form === form && held.label === JSON.stringify(label) ? held.width : undefined));
          return (
            <Fragment key={tab.id}>
              {before && dropSlot}
              <div
                role="tab"
                aria-selected={active}
                data-testid="tab"
                data-tab={tab.id}
                title={editing === tab.id ? undefined : tabHover(label, marks.words)}
                {...frame}
                data-held={width !== undefined || undefined}
                data-follows={(frozen !== null && follower === tab.id) || undefined}
                style={moving ? { ...frame.style, ...hiddenTab } : width !== undefined ? ({ ...frame.style, '--held-width': `${width}px` } as CSSProperties) : frame.style}
                draggable
                onMouseEnter={(event) => setHeld({ id: tab.id, width: event.currentTarget.getBoundingClientRect().width, form, label: JSON.stringify(label) })}
                onMouseLeave={() => setHeld(null)}
                onMouseDown={(event) => {
                  if (event.button === 0) {
                    onActivate(tab.id);
                    focusPage();
                  }
                  if (event.button !== 0) event.preventDefault();
                }}
                onAuxClick={(event) => {
                  if (event.button === 1) closeByPointer(tab.id);
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  onMenu(tab.id, { x: event.clientX, y: event.clientY });
                }}
                onDoubleClick={(event) => {
                  if (!(event.target instanceof Element && event.target.closest('button') !== null)) onEdit(tab.id);
                }}
                onDragStart={(event) => {
                  setHeld(null);
                  setFrozen(null);
                  event.dataTransfer.setData(dragType, tab.id);
                  event.dataTransfer.effectAllowed = 'move';
                  tabDrag.id = tab.id;
                  tabDrag.foreign = false;
                  tabDrag.width = event.currentTarget.getBoundingClientRect().width;
                  tabDragStarted();
                }}
                onDragEnd={(event) => {
                  const out = event.dataTransfer.dropEffect === 'none' && !insideWindow(event);
                  const elsewhere = event.dataTransfer.dropEffect !== 'none' && tabDrag.dropped !== true;
                  tabDragEnded(elsewhere || out ? tab.id : null);
                  if (out) onDragOut(tab.id);
                }}
              >
                <TabFace label={label} marks={marks} locked={locked} editing={editing === tab.id} closeKey={terminalPageOf(tab.page) === null ? 'Ctrl+W' : 'Ctrl+F4'} onRename={(name) => onRename(tab.id, name)} onLock={() => onLock(tab.id, !locked)} onClose={() => closeByPointer(tab.id)} />
              </div>
            </Fragment>
          );
        })}
        {slotAt !== null && slotAt >= others && dropSlot}
      </div>
      <div aria-hidden="true" data-testid="tab-row-shield" className="no-drag pointer-events-none absolute inset-0" />
      {more.left && (
        <button type="button" tabIndex={-1} aria-label="Scroll the Tabs left" title="More Tabs on the left" data-side="left" onMouseDown={keepFocus} onClick={() => page(-1)} className="no-drag tab-arrow">
          <Icon name="right" className="size-3.5 rotate-180" />
        </button>
      )}
      {more.right && (
        <button type="button" tabIndex={-1} aria-label="Scroll the Tabs right" title="More Tabs on the right" data-side="right" onMouseDown={keepFocus} onClick={() => page(1)} className="no-drag tab-arrow">
          <Icon name="right" className="size-3.5" />
        </button>
      )}
      </div>
      <button
        type="button"
        aria-label="New Tab"
        onMouseDown={keepFocus}
        title={`New Tab (Ctrl+T)${onNewMenu === undefined ? '' : '\nRight-click: an incognito Session, or a Terminal'}`}
        onClick={onNew}
        onContextMenu={(event) => {
          if (onNewMenu === undefined) return;
          event.preventDefault();
          onNewMenu({ x: event.clientX, y: event.clientY });
        }}
        className="no-drag strip-button ml-1.5"
      >
        <Icon name="plus" />
      </button>
      <TabList state={state} labelOf={labelOf} stateOf={stateOf} onActivate={onActivate} onReopen={onReopen} {...(onSaveWindow === undefined ? {} : { onSaveWindow })} />
    </>
  );
}
