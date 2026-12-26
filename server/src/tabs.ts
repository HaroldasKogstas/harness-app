import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import type { ClientMessage } from '@harness/protocol';
import { isFrameWindow, isRemoteWindow } from '@harness/protocol/devices';
import { awayForm } from '@harness/protocol/launch';
import { gitPreset, lastClosed, closedOf, withClosed, historySteps, mainWindow, realmOf, remotePage, placedAgain, remoteTabOf, remoteWindowKeptMs, runOwnerPrefix, sameRealm, sameRemoteTab, showsSession, tabKind, TabPage, terminalPage, terminalPageOf, type ClosedTab, type Panels, type PresetState, type RemoteTabState, type Tab, type TabsState, type WindowInfo, type WindowPlace, type WindowPreset } from '@harness/protocol/tabs';
import { arrange, groupOf, groupsOf, insert, normalize, place, removeTab, renamed, resize, SplitNode, tabOrder, type GroupTarget } from '@harness/protocol/tab-groups';
import { manyPages } from '@harness/protocol/tabs-ahead';
import { callEach } from './listeners.ts';

export type Tabs = {
  state(): TabsState;
  held(): ReadonlySet<string>;
  newTab(page?: TabPage): void;
  close(tabId: string, next?: string): void;
  closeOthers(tabId: string): void;
  activate(tabId: string): void;
  move(tabId: string, index: number): void;
  place(tabId: string, target: GroupTarget, next?: string): void;
  resize(splitId: string, ratio: number): void;
  reopen(closedId: string): void;
  reopenLast(): void;
  openSession(sessionId: string, options?: { newTab?: boolean | undefined; id?: string | undefined }): void;
  openPage(page: TabPage, options?: { newTab?: boolean | undefined; id?: string | undefined }): void;
  openRemote(state: RemoteTabState, here?: string, newTab?: boolean, id?: string): string | null;
  runPage(tabId: string, page: TabPage): void;
  pages(): TabPage[];
  historyPages(tabId: string): TabPage[];
  lock(tabId: string, locked: boolean): void;
  setPageState(tabId: string, state: unknown): void;
  hold(tabId: string, sessionId: string): void;
  holdRemote(tabId: string, state: RemoteTabState): void;
  openBeside(sessionId: string, near: string, remote?: RemoteTabState): void;
  follow(tabId: string, sessionId: string): void;
  back(tabId?: string): void;
  forward(tabId?: string): void;
  toSession(): void;
  gone(sessionId: string): void;
  dropGone(): void;
  moved(moves: ReadonlyArray<{ from: string; to: string }>): void;
  subscribe(listener: (state: TabsState) => void): () => void;
};

export type TabStore = Tabs & {
  state(window?: string): TabsState;
  window(id: string): Tabs;
  all(): Tab[];
  windowOf(tabId: string): string | undefined;
  busy(tabId: string, on: boolean): void;
  formOf(tabId: string): object | null;
  windows(): WindowInfo[];
  panels(window: string): Panels;
  setPanels(window: string, change: Partial<Panels>): void;
  toNewWindow(tabId: string, place?: WindowPlace, next?: string): string | null;
  newWindow(page?: TabPage): string;
  closeWindow(window: string): void;
  touch(window: string): () => void;
  openPreset(preset: WindowPreset): string;
  snapshot(window: string): Omit<PresetState, 'panels'> | null;
  setPreset(window: string | null, preset: string): void;
  onFront(listener: (window: string) => void): () => void;
};

export function foreignTab(store: Pick<TabStore, 'windowOf'>, message: ClientMessage, window: string): boolean {
  const tab = message.type === 'fork' ? null : 'tab' in message ? (message.tab ?? null) : 'owner' in message && message.owner?.startsWith('tab:') === true ? message.owner.slice('tab:'.length) : null;
  const holder = tab === null ? undefined : store.windowOf(tab);
  return holder !== undefined && !sameRealm(holder, window);
}

const Step = z.object({ sessionId: z.string().nullable(), page: TabPage.nullable() });

type Step = z.infer<typeof Step>;

const blankForm = {};

const covers = ({ page }: Step): boolean => page !== null && !['new-session', terminalPage, remotePage].includes(page.id);

const History = z.object({ back: z.array(Step), forward: z.array(Step) });

type History = z.infer<typeof History>;

type Row = { id: string; position: number; session_id: string | null; page: string | null; active: number; closed_at: number | null; history: string | null; locked: number; window_id: string | null; closed_group: string | null; closed_index: number | null };

type WindowRowData = { id: string; layout: string | null; preset: string | null; sidebar_hidden: number; rail_hidden: number; status_hidden: number | null; page_rail_hidden: number | null; used_at: number | null };

const frameKeptMs = 60 * 60 * 1000;

const remoteKeptMs = (window: string, tabs: readonly Tab[]): number => (isFrameWindow(window) || (/:p-new-session-[A-Za-z0-9]+$/.test(window) && tabs.every((tab) => tab.sessionId !== null)) ? frameKeptMs : remoteWindowKeptMs);

type Part = { id: string; tabs: Tab[]; active: string; layout: SplitNode; preset: string | null; panels: Panels; usedAt?: number };

const shownPanels: Panels = { sidebarHidden: false, railHidden: false, statusHidden: false, pageRailHidden: true };

const newTabOf = (): Tab => ({ id: randomUUID(), sessionId: null, page: null, locked: false });

const emptyHistory = (): History => ({ back: [], forward: [] });

function parsed<T>(schema: z.ZodType<T>, text: string | null): T | null {
  if (text === null) return null;
  try {
    return schema.parse(JSON.parse(text));
  } catch {
    return null;
  }
}

function withOwnForm(page: TabPage | null): TabPage | null {
  const state = remoteTabOf(page);
  if (state?.view !== 'page' || state.page !== 'new-session' || state.terminal !== undefined) return page;
  const form = awayForm(state.device, state.folder ?? null);
  return { id: 'new-session', state: { ...form, worktree: state.fresh === true, away: { ...form.away, worktreeFolder: state.place ?? null } } };
}

const ownSteps = (steps: Step[]): Step[] => steps.map((step) => ({ ...step, page: withOwnForm(step.page) }));

const arranged = (part: Part, tabs: Tab[], active: string, layout: SplitNode | null | undefined, home: string | undefined): Part => ({ ...part, ...arrange(tabs, active, layout, home, randomUUID) });

function load(db: DatabaseSync, now: number): { parts: Part[]; closed: ClosedTab[]; histories: Map<string, History> } {
  const rows = (db.prepare('SELECT id, position, session_id, page, active, closed_at, history, locked, window_id, closed_group, closed_index FROM tabs ORDER BY position').all() as Row[]).sort((a, b) => a.position - b.position);
  const tabOf = (row: Row): Tab => ({ id: row.id, sessionId: row.session_id, page: withOwnForm(parsed(TabPage, row.page)), locked: row.locked === 1 });
  const open = rows.filter((row) => row.closed_at === null);
  const histories = new Map(rows.flatMap((row) => {
    const history = parsed(History, row.history);
    return history === null ? [] : [[row.id, { back: ownSteps(history.back), forward: ownSteps(history.forward) }] as const];
  }));
  const stored = db.prepare('SELECT id, layout, preset, sidebar_hidden, rail_hidden, status_hidden, page_rail_hidden, used_at FROM tab_windows ORDER BY position').all() as WindowRowData[];
  const extras = stored.flatMap((window): Part[] => {
    const own = open.filter((row) => row.window_id === window.id);
    if (window.id === mainWindow || own.length === 0) return [];
    const tabs = own.map(tabOf);
    if (isRemoteWindow(window.id) && (window.used_at === null || now - window.used_at > remoteKeptMs(window.id, tabs))) return [];
    const part: Part = { id: window.id, tabs, active: '', layout: { kind: 'group', id: randomUUID(), tabs: [], active: '' }, preset: window.preset, panels: { sidebarHidden: window.sidebar_hidden === 1, railHidden: window.rail_hidden === 1, statusHidden: window.status_hidden === 1, pageRailHidden: window.page_rail_hidden !== 0 }, ...(window.used_at === null ? {} : { usedAt: window.used_at }) };
    return [arranged(part, tabs, own.find((row) => row.active === 1)?.id ?? tabs[0]?.id ?? '', parsed(SplitNode, window.layout), undefined)];
  });
  const kept = new Set(extras.map((part) => part.id));
  const own = open.filter((row) => row.window_id === null || (!kept.has(row.window_id) && !isRemoteWindow(row.window_id)));
  const tabs = own.length === 0 ? [newTabOf()] : own.map(tabOf);
  const active = own.find((row) => row.active === 1)?.id ?? tabs[0]?.id ?? '';
  const saved = db.prepare('SELECT layout FROM tab_layout WHERE id = 1').get() as { layout: string } | undefined;
  const main: Part = { id: mainWindow, tabs, active, layout: { kind: 'group', id: randomUUID(), tabs: [], active: '' }, preset: null, panels: shownPanels };
  const closed = rows
    .filter((row) => row.closed_at !== null && (row.window_id === null || kept.has(row.window_id) || !isRemoteWindow(row.window_id)))
    .map((row): ClosedTab => ({ ...tabOf(row), closedAt: row.closed_at ?? 0, window: row.window_id !== null && kept.has(row.window_id) ? row.window_id : mainWindow, ...(row.closed_group === null ? {} : { group: row.closed_group }), ...(row.closed_index === null ? {} : { index: row.closed_index }) }))
    .sort((a, b) => b.closedAt - a.closedAt);
  return { parts: [arranged(main, tabs, active, parsed(SplitNode, saved?.layout ?? null), undefined), ...extras], closed: withClosed(closed, []), histories };
}

export function openTabs(db: DatabaseSync, now: () => number = Date.now, exists: (sessionId: string) => boolean = () => true, incognito: (tab: Pick<Tab, 'id' | 'sessionId'>) => boolean = () => false): TabStore {
  const loaded = load(db, now());
  let parts = loaded.parts;
  let closed = loaded.closed;
  const histories = loaded.histories;
  const places = new Map<string, WindowPlace>();
  const connected = new Map<string, number>();
  const listeners = new Set<() => void>();
  const fronts = new Set<(window: string) => void>();
  const upsert = db.prepare(
    'INSERT INTO tabs (id, position, session_id, page, active, closed_at, history, locked, window_id, closed_group, closed_index) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET position = excluded.position, session_id = excluded.session_id, page = excluded.page, active = excluded.active, closed_at = excluded.closed_at, history = excluded.history, locked = excluded.locked, window_id = excluded.window_id, closed_group = excluded.closed_group, closed_index = excluded.closed_index',
  );
  const prune = db.prepare('DELETE FROM tabs WHERE id NOT IN (SELECT value FROM json_each(?))');
  const saveLayout = db.prepare('INSERT INTO tab_layout (id, layout) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET layout = excluded.layout');
  const saveWindow = db.prepare(
    'INSERT INTO tab_windows (id, position, layout, preset, sidebar_hidden, rail_hidden, status_hidden, page_rail_hidden, used_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET position = excluded.position, layout = excluded.layout, preset = excluded.preset, sidebar_hidden = excluded.sidebar_hidden, rail_hidden = excluded.rail_hidden, status_hidden = excluded.status_hidden, page_rail_hidden = excluded.page_rail_hidden, used_at = excluded.used_at',
  );
  const pruneWindows = db.prepare('DELETE FROM tab_windows WHERE id NOT IN (SELECT value FROM json_each(?))');

  function save(): void {
    db.exec('BEGIN');
    try {
      const page = (tab: Tab): string | null => (tab.page === null ? null : JSON.stringify(tab.page));
      const history = (tab: Tab): string | null => {
        const kept = histories.get(tab.id);
        return kept === undefined ? null : JSON.stringify(kept);
      };
      let position = 0;
      for (const part of parts) for (const tab of part.tabs) upsert.run(tab.id, position++, tab.sessionId, page(tab), tab.id === part.active ? 1 : 0, null, history(tab), tab.locked === true ? 1 : 0, part.id === mainWindow ? null : part.id, null, null);
      closed.forEach((tab, index) => upsert.run(tab.id, index, tab.sessionId, page(tab), 0, tab.closedAt, history(tab), tab.locked === true ? 1 : 0, tab.window === undefined || tab.window === mainWindow ? null : tab.window, tab.group ?? null, tab.index ?? null));
      const kept = [...parts.flatMap((part) => part.tabs), ...closed].map((tab) => tab.id);
      for (const id of histories.keys()) if (!kept.includes(id)) histories.delete(id);
      prune.run(JSON.stringify(kept));
      saveLayout.run(JSON.stringify(mainPart().layout));
      const extras = parts.filter((part) => part.id !== mainWindow);
      extras.forEach((part, index) => saveWindow.run(part.id, index, JSON.stringify(part.layout), part.preset, part.panels.sidebarHidden ? 1 : 0, part.panels.railHidden ? 1 : 0, part.panels.statusHidden ? 1 : 0, part.panels.pageRailHidden ? 1 : 0, part.usedAt ?? null));
      pruneWindows.run(JSON.stringify(extras.map((part) => part.id)));
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  const cameFrom = new Map<string, string>();
  const forms = new WeakMap<TabPage, object>();
  const formIn = (page: TabPage | null): object => (page === null ? blankForm : (forms.get(page) ?? page));

  const mainPart = (): Part => parts.find((part) => part.id === mainWindow) ?? (parts[0] as Part);
  const partOf = (window: string): Part | undefined => parts.find((part) => part.id === window);
  const holderPart = (tabId: string): Part | undefined => parts.find((part) => part.tabs.some((tab) => tab.id === tabId));
  const allTabs = (): Tab[] => parts.flatMap((part) => part.tabs);
  const states = new WeakMap<Part, { closed: ClosedTab[]; state: TabsState }>();
  const emptyStates = new Map<string, { closed: ClosedTab[]; state: TabsState }>();

  function stateOf(window: string): TabsState {
    const part = partOf(window);
    const kept = part === undefined ? emptyStates.get(window) : states.get(part);
    if (kept !== undefined && kept.closed === closed) return kept.state;
    const own = closedOf(closed, window);
    const state: TabsState = part === undefined ? { tabs: [], active: '', closed: own, layout: { kind: 'group', id: window, tabs: [], active: '' } } : { tabs: part.tabs, active: part.active, closed: own, layout: part.layout };
    if (part === undefined) emptyStates.set(window, { closed, state });
    else states.set(part, { closed, state });
    return state;
  }

  function settled(part: Part, tabs: Tab[], active: string, layout: SplitNode | null): Part | null {
    if (tabs.length === 0 && part.id !== mainWindow) return null;
    const kept = tabs.length === 0 ? [newTabOf()] : tabs;
    return arranged(part, kept, tabs.length === 0 ? (kept[0]?.id ?? '') : active, layout, groupOf(part.layout, part.active)?.id);
  }

  function commit(changes: ReadonlyArray<readonly [string, Part | null]>, nextClosed: ClosedTab[] = closed): void {
    let next = [...parts];
    for (const [id, part] of changes) {
      const index = next.findIndex((item) => item.id === id);
      if (part === null) next = next.filter((item) => item.id !== id);
      else if (index < 0) next.push(part);
      else next[index] = part;
    }
    parts = next;
    const open = new Set(next.map((part) => part.id));
    closed = nextClosed === closed && closed.every((tab) => open.has(tab.window ?? mainWindow)) ? closed : withClosed(nextClosed.filter((tab) => !incognito(tab)).flatMap((tab) => (open.has(tab.window ?? mainWindow) ? [tab] : isRemoteWindow(tab.window ?? mainWindow) ? [] : [{ ...tab, window: mainWindow }])), []);
    save();
    callEach(listeners, []);
  }

  function change(part: Part, tabs: Tab[], active: string, layout: SplitNode | null = part.layout, nextClosed?: ClosedTab[]): void {
    commit([[part.id, settled(part, tabs, active, layout)]], nextClosed);
  }

  const front = (window: string): void => {
    if (!isRemoteWindow(window)) callEach(fronts, [window]);
  };
  const holder = (sessionId: string, realm: string | null = null): { part: Part; tab: Tab } | undefined => {
    for (const part of parts) {
      if (realm !== null && realmOf(part.id) !== realm) continue;
      const tab = part.tabs.find((item) => item.sessionId === sessionId);
      if (tab !== undefined) return { part, tab };
    }
    return undefined;
  };
  const remoteHolder = (state: RemoteTabState, realm: string): { part: Part; tab: Tab } | undefined => {
    for (const part of parts) {
      if (realmOf(part.id) !== realm) continue;
      const tab = part.tabs.find((item) => {
        const remote = remoteTabOf(item.page);
        return remote !== null && sameRemoteTab(remote, state);
      });
      if (tab !== undefined) return { part, tab };
    }
    return undefined;
  };
  const activeOf = (part: Part): Tab | undefined => part.tabs.find((tab) => tab.id === part.active);
  const historyOf = (tabId: string): History => histories.get(tabId) ?? histories.set(tabId, emptyHistory()).get(tabId) ?? emptyHistory();
  const busyTabs = new Set<string>();
  const stays = (tab: Tab): boolean => busyTabs.has(tab.id) || incognito(tab);
  const inPlace = (tab: Tab | undefined, newTab: boolean | undefined, page?: TabPage): tab is Tab =>
    tab !== undefined && newTab !== true && !stays(tab) && (tab.locked !== true || (page !== undefined && tab.page?.id === page.id));
  const replaced = (part: Part, tabId: string, step: Partial<Tab>): Tab[] => part.tabs.map((tab) => (tab.id === tabId ? { ...tab, ...step } : tab));

  function showIn(found: { part: Part; tab: Tab }, from: Part): void {
    if (found.tab.id !== found.part.active) cameFrom.clear();
    change(found.part, found.part.tabs, found.tab.id);
    if (found.part.id !== from.id) front(found.part.id);
  }

  function push(tab: Tab, step: Step): void {
    const part = holderPart(tab.id);
    if (part === undefined) return;
    const history = historyOf(tab.id);
    history.back = [...history.back, { sessionId: tab.sessionId, page: tab.page }].slice(-historySteps);
    history.forward = [];
    change(part, replaced(part, tab.id, step), part.active);
  }

  const idOf = (given: string | undefined): string => (given === undefined || [...allTabs(), ...closed].some((tab) => tab.id === given) ? randomUUID() : given);

  function append(part: Part, tab: Tab): void {
    cameFrom.set(tab.id, part.active);
    change(part, [...part.tabs, tab], tab.id);
  }

  function travel(tab: Tab, from: 'back' | 'forward', fallback: Step | null): void {
    const part = holderPart(tab.id);
    if (part === undefined) return;
    const history = historyOf(tab.id);
    const to = from === 'back' ? 'forward' : 'back';
    for (let step = history[from].pop(); step !== undefined; step = history[from].pop()) {
      if (step.sessionId !== null && !exists(step.sessionId)) continue;
      const away = remoteTabOf(step.page);
      const other = away?.view === 'session' ? remoteHolder(away, realmOf(part.id)) : step.sessionId === null ? undefined : holder(step.sessionId, realmOf(part.id));
      if (other !== undefined && other.tab.id !== tab.id && fallback !== null) continue;
      if (other !== undefined && other.tab.id !== tab.id) {
        showIn(other, part);
        return;
      }
      if (fallback === null) history[to].push({ sessionId: tab.sessionId, page: tab.page });
      change(part, replaced(part, tab.id, step), part.active);
      return;
    }
    if (fallback !== null) change(part, replaced(part, tab.id, fallback), part.active);
    else save();
  }

  function withTab(tabId: string, run: (part: Part, tab: Tab) => void): void {
    const part = holderPart(tabId);
    const tab = part?.tabs.find((item) => item.id === tabId);
    if (part !== undefined && tab !== undefined) run(part, tab);
  }

  function gone(sessionId: string): void {
    for (const tab of allTabs().filter((item) => item.sessionId === sessionId)) travel(tab, 'back', { sessionId: null, page: null });
  }

  function leave(part: Part, tabId: string, next?: string): readonly [string, Part | null] {
    const removed = removeTab(part.layout, tabId, next);
    const rest = part.tabs.filter((item) => item.id !== tabId);
    const back = rest.find((item) => item.id === cameFrom.get(tabId))?.id;
    cameFrom.delete(tabId);
    return [part.id, settled(part, rest, tabId !== part.active ? part.active : (back ?? removed.next ?? rest[0]?.id ?? ''), removed.node)];
  }

  const global = {
    held: () => new Set(allTabs().flatMap((tab) => (tab.sessionId === null ? [] : [tab.sessionId]))),
    close(tabId: string, wanted?: string) {
      withTab(tabId, (part, tab) => {
        const [, next] = leave(part, tabId, wanted);
        const group = groupOf(part.layout, tabId);
        commit([[part.id, next]], withClosed(closed, [{ ...tab, closedAt: now(), window: part.id, ...(group === undefined ? {} : { group: group.id, index: group.tabs.indexOf(tabId) }) }]));
      });
    },
    closeOthers(tabId: string) {
      const part = holderPart(tabId);
      const group = part === undefined ? undefined : groupOf(part.layout, tabId);
      if (part === undefined || group === undefined) return;
      const closedAt = now();
      const others = group.tabs.flatMap((id, index): ClosedTab[] => {
        const tab = part.tabs.find((item) => item.id === id);
        return tab === undefined || id === tabId || (tab.sessionId !== null && incognito(tab)) ? [] : [{ ...tab, closedAt: closedAt + index, window: part.id, group: group.id, index: group.tabs.indexOf(tabId) < index ? 1 : 0 }];
      });
      change(part, part.tabs.filter((tab) => !others.some((other) => other.id === tab.id)), tabId, part.layout, withClosed(closed, others.reverse()));
    },
    activate(tabId: string) {
      withTab(tabId, (part) => {
        if (tabId === part.active) return;
        cameFrom.clear();
        change(part, part.tabs, tabId);
      });
    },
    move(tabId: string, index: number) {
      withTab(tabId, (part) => {
        const group = groupOf(part.layout, tabId);
        if (group !== undefined) change(part, part.tabs, part.active, place(part.layout, tabId, { group: group.id, index }, randomUUID));
      });
    },
    runPage(tabId: string, page: TabPage) {
      withTab(tabId, (part, tab) => {
        if (inPlace(tab, false, page)) change(part, replaced(part, tab.id, { sessionId: tab.sessionId, page }), tab.id);
        else append(part, { id: randomUUID(), sessionId: null, page, locked: false });
      });
    },
    pages: () => allTabs().flatMap((tab) => [tab.page, ...[...(histories.get(tab.id)?.back ?? []), ...(histories.get(tab.id)?.forward ?? [])].map((step) => step.page)]).filter((page) => page !== null),
    historyPages: (tabId: string) => [...(histories.get(tabId)?.forward ?? []), ...(histories.get(tabId)?.back ?? [])].reverse().flatMap((step) => (step.page === null ? [] : [step.page])),
    lock(tabId: string, locked: boolean) {
      withTab(tabId, (part) => change(part, replaced(part, tabId, { locked }), part.active));
    },
    setPageState(tabId: string, pageState: unknown) {
      withTab(tabId, (part, tab) => {
        if (tab.page == null && tab.sessionId !== null) return;
        const page: TabPage = { ...(tab.page ?? { id: 'new-session' }), state: pageState };
        forms.set(page, formIn(tab.page));
        change(part, replaced(part, tabId, { sessionId: tab.sessionId, page }), part.active);
      });
    },
    follow(tabId: string, sessionId: string) {
      withTab(tabId, (part, tab) => {
        if (inPlace(tab, false)) push(tab, { sessionId, page: null });
        else append(part, { id: randomUUID(), sessionId, page: null, locked: false });
      });
    },
    hold(tabId: string, sessionId: string) {
      withTab(tabId, (part) => change(part, replaced(part, tabId, { sessionId, page: null }), part.active));
    },
    holdRemote(tabId: string, state: RemoteTabState) {
      withTab(tabId, (part) => change(part, replaced(part, tabId, { sessionId: null, page: { id: remotePage, state } }), part.active));
    },
    openBeside(sessionId: string, near: string, remote?: RemoteTabState) {
      if (remote === undefined && holder(sessionId) !== undefined) return;
      const found = holder(near);
      const part = found?.part ?? mainPart();
      const tab: Tab = remote === undefined ? { id: randomUUID(), sessionId, page: null, locked: false } : { id: randomUUID(), sessionId: null, page: { id: remotePage, state: remote }, locked: false };
      const tabs = [...part.tabs, tab];
      const home = groupOf(part.layout, found?.tab.id ?? part.active)?.id;
      change(part, tabs, part.active, normalize(part.layout, tabs.map((item) => item.id), part.active, home, randomUUID));
    },
    gone,
    dropGone() {
      for (const sessionId of new Set(allTabs().flatMap((tab) => (tab.sessionId === null || exists(tab.sessionId) ? [] : [tab.sessionId])))) gone(sessionId);
    },
    moved(moves: ReadonlyArray<{ from: string; to: string }>) {
      const to = new Map(moves.map((move) => [move.from, move.to]));
      const follow = <T extends Step>(step: T): T => (step.sessionId !== null && to.has(step.sessionId) ? { ...step, sessionId: to.get(step.sessionId) ?? null } : step);
      for (const history of histories.values()) {
        history.back = history.back.map(follow);
        history.forward = history.forward.map(follow);
      }
      commit(
        parts.map((part) => [part.id, { ...part, tabs: part.tabs.map(follow) }] as const),
        closed.map(follow),
      );
    },
  };

  function scoped(window: string): Tabs {
    const own = (): Part | undefined => partOf(window);
    const realm = realmOf(window);
    const only =
      <A extends unknown[]>(run: (tabId: string, ...rest: A) => void) =>
      (tabId: string, ...rest: A): void => {
        const part = holderPart(tabId);
        if (part !== undefined && sameRealm(part.id, window)) run(tabId, ...rest);
      };
    const reopen = (found: ClosedTab, rest: ClosedTab[]): void => {
      const part = own();
      if (part === undefined) return;
      const { closedAt: _, window: __, group, index, ...kept } = found;
      const tab = { ...kept, page: freshPage(kept.page) };
      const other = tab.sessionId === null ? undefined : holder(tab.sessionId, realm);
      if (other !== undefined) {
        change(other.part, other.part.tabs, other.tab.id, other.part.layout, rest);
        if (other.part.id !== part.id) front(other.part.id);
      } else change(part, [...part.tabs, tab], tab.id, group === undefined ? part.layout : insert(part.layout, tab.id, { group, ...(index === undefined ? {} : { index }) }, randomUUID), rest);
    };
    return {
      ...global,
      close: only(global.close),
      closeOthers: only(global.closeOthers),
      activate: only(global.activate),
      move: only(global.move),
      runPage: only(global.runPage),
      lock: only(global.lock),
      setPageState: only(global.setPageState),
      follow: only(global.follow),
      hold: only(global.hold),
      holdRemote: only(global.holdRemote),
      state: () => stateOf(window),
      newTab(page) {
        const part = own();
        if (part !== undefined) append(part, { ...newTabOf(), page: page ?? null });
      },
      place(tabId, target, wanted) {
        const part = own();
        const from = holderPart(tabId);
        const tab = from?.tabs.find((item) => item.id === tabId);
        if (part === undefined || from === undefined || tab === undefined || !sameRealm(from.id, window)) return;
        if (from.id === part.id) {
          const next = place(part.layout, tabId, target, randomUUID, wanted);
          if (next !== part.layout) change(part, part.tabs, tabId, next);
          return;
        }
        const layout = insert(part.layout, tabId, target, randomUUID);
        if (layout === part.layout) return;
        commit([leave(from, tabId), [part.id, settled(part, [...part.tabs, tab], tabId, layout)]]);
      },
      resize(splitId, ratio) {
        const part = own();
        if (part !== undefined) change(part, part.tabs, part.active, resize(part.layout, splitId, ratio));
      },
      reopen(closedId) {
        const found = closed.find((tab) => tab.id === closedId);
        if (found !== undefined && sameRealm(found.window ?? mainWindow, window)) reopen(found, closed.filter((item) => item.id !== closedId));
      },
      reopenLast() {
        const { tab, rest } = lastClosed(closed, window, exists);
        if (tab !== undefined) reopen(tab, rest);
        else if (rest.length !== closed.length) commit([], rest);
      },
      openSession(sessionId, options = {}) {
        const part = own();
        if (part === undefined) return;
        const other = holder(sessionId, realm);
        const tab = activeOf(part);
        if (other !== undefined) {
          if (other.tab.page !== null) push(other.tab, { sessionId, page: null });
          const again = holder(sessionId, realm);
          if (again !== undefined) showIn(again, part);
        } else if (inPlace(tab, options.newTab === true || incognito({ id: '', sessionId }))) push(tab, { sessionId, page: null });
        else append(part, { id: idOf(options.id), sessionId, page: null, locked: false });
      },
      openPage(page, options = {}) {
        const part = own();
        if (part === undefined) return;
        const tab = activeOf(part);
        if (options.newTab !== true && page.state === undefined && tab?.page?.id === page.id && !manyPages.has(page.id)) return;
        if (inPlace(tab, options.newTab, page)) return push(tab, { sessionId: tab.sessionId, page });
        const open = options.newTab === true || manyPages.has(page.id) ? undefined : part.tabs.find((item) => item.page?.id === page.id);
        if (open === undefined) return append(part, { id: idOf(options.id), sessionId: null, page, locked: false });
        if (page.state !== undefined) push(open, { sessionId: open.sessionId, page });
        showIn({ part: holderPart(open.id) ?? part, tab: open }, part);
      },
      openRemote(state, here, newTab, id) {
        const part = own();
        const page = { id: remotePage, state };
        const from = here === undefined ? undefined : part?.tabs.find((tab) => tab.id === here);
        if (part === undefined) return null;
        if (from !== undefined && from.locked !== true && !stays(from)) {
          push(from, { sessionId: from.sessionId, page });
          return null;
        }
        if (from !== undefined) {
          const tab: Tab = { id: randomUUID(), sessionId: null, page, locked: false };
          historyOf(tab.id).back = [{ sessionId: null, page: from.page }];
          append(part, tab);
          return tab.id;
        }
        const open = remoteHolder(state, realm);
        const remote = remoteTabOf(open?.tab.page);
        if (open !== undefined && remote !== null) {
          const next = placedAgain(remote, state);
          showIn(next === remote ? open : { ...open, part: { ...open.part, tabs: replaced(open.part, open.tab.id, { page: { id: remotePage, state: next } }) } }, part);
          return null;
        }
        const active = activeOf(part);
        if (newTab === false && inPlace(active, newTab)) push(active, { sessionId: null, page });
        else append(part, { id: idOf(id), sessionId: null, page, locked: false });
        return null;
      },
      back(tabId) {
        const tab = own() === undefined ? undefined : tabId === undefined ? activeOf(own() as Part) : own()?.tabs.find((item) => item.id === tabId);
        if (tab !== undefined && tab.locked !== true && !incognito(tab)) travel(tab, 'back', null);
      },
      forward(tabId) {
        const tab = own() === undefined ? undefined : tabId === undefined ? activeOf(own() as Part) : own()?.tabs.find((item) => item.id === tabId);
        if (tab !== undefined && tab.locked !== true && !incognito(tab)) travel(tab, 'forward', null);
      },
      toSession() {
        const part = own();
        const tab = part === undefined ? undefined : activeOf(part);
        if (part === undefined || tab === undefined || showsSession(tab)) return;
        if (tab.locked === true && tab.sessionId === null) return append(part, newTabOf());
        const history = historyOf(tab.id);
        const index = history.back.findLastIndex((step) => step.sessionId === tab.sessionId && (step.page === null || (step.sessionId === null && step.page.id === 'new-session') || remoteTabOf(step.page)?.view === 'session'));
        const home = history.back[index];
        if (home === undefined) return push(tab, { sessionId: tab.sessionId, page: null });
        history.forward = [...history.forward, { sessionId: tab.sessionId, page: tab.page }, ...history.back.slice(index + 1).reverse()];
        history.back = history.back.slice(0, index);
        change(part, replaced(part, tab.id, home), part.active);
      },
      subscribe(listener) {
        let last = stateOf(window);
        const call = (): void => {
          const next = stateOf(window);
          if (next === last) return;
          last = next;
          listener(next);
        };
        listeners.add(call);
        return () => listeners.delete(call);
      },
    };
  }

  function freshPage(page: TabPage | null): TabPage | null {
    const terminal = terminalPageOf(page);
    return terminal === null ? withOwnForm(page) : { id: page?.id ?? '', state: { ...terminal, owner: `${runOwnerPrefix}${randomUUID()}` } };
  }

  function freshTab(tab: PresetState['tabs'][number]): Tab {
    return { id: randomUUID(), sessionId: tab.sessionId, page: freshPage(tab.page), locked: tab.locked === true };
  }

  save();

  const main = scoped(mainWindow);
  return {
    ...main,
    ...global,
    state: (window: string = mainWindow) => stateOf(window),
    subscribe(listener) {
      const call = (): void => listener(stateOf(mainWindow));
      listeners.add(call);
      return () => listeners.delete(call);
    },
    window: scoped,
    all: allTabs,
    windowOf: (tabId) => holderPart(tabId)?.id,
    busy: (tabId, on) => void (on ? busyTabs.add(tabId) : busyTabs.delete(tabId)),
    formOf(tabId) {
      const tab = allTabs().find((item) => item.id === tabId);
      const step = tab !== undefined && covers(tab) ? histories.get(tabId)?.back.findLast((item) => !covers(item)) : tab;
      return step !== undefined && tabKind(step) === 'new-session' ? formIn(step.page) : null;
    },
    windows: () => parts.filter((part) => part.id !== mainWindow && !isRemoteWindow(part.id)).map((part) => ({ id: part.id, preset: part.preset, ...(places.has(part.id) ? { place: places.get(part.id) as WindowPlace } : {}) })),
    panels: (window) => partOf(window)?.panels ?? shownPanels,
    setPanels(window, next) {
      const part = partOf(window);
      if (part === undefined || part.id === mainWindow) return;
      const panels = { ...part.panels, ...next };
      if (panels.sidebarHidden !== part.panels.sidebarHidden || panels.railHidden !== part.panels.railHidden || panels.statusHidden !== part.panels.statusHidden || panels.pageRailHidden !== part.panels.pageRailHidden) commit([[part.id, { ...part, panels }]]);
    },
    toNewWindow(tabId, at, next) {
      const from = holderPart(tabId);
      const tab = from?.tabs.find((item) => item.id === tabId);
      if (from === undefined || tab === undefined || from.tabs.length < 2 || isRemoteWindow(from.id)) return null;
      const id = randomUUID();
      if (at !== undefined) places.set(id, at);
      const part: Part = { id, tabs: [tab], active: tab.id, layout: { kind: 'group', id: randomUUID(), tabs: [tab.id], active: tab.id }, preset: null, panels: { sidebarHidden: true, railHidden: true, statusHidden: false, pageRailHidden: true } };
      commit([leave(from, tabId, next), [id, part]]);
      return id;
    },
    newWindow(page) {
      const tab = { ...newTabOf(), page: page ?? null };
      const id = randomUUID();
      commit([[id, { id, tabs: [tab], active: tab.id, layout: { kind: 'group', id: randomUUID(), tabs: [tab.id], active: tab.id }, preset: null, panels: shownPanels }]]);
      return id;
    },
    closeWindow(window) {
      const part = partOf(window);
      if (part === undefined || part.id === mainWindow) return;
      if (isRemoteWindow(part.id)) return commit([[part.id, null]]);
      const closedAt = now();
      const gone = tabOrder(part.layout).flatMap((id, index) => {
        const tab = part.tabs.find((item) => item.id === id);
        return tab === undefined ? [] : [{ ...tab, closedAt: closedAt + index }];
      });
      const staying = part.tabs.filter((tab) => tab.sessionId !== null && incognito(tab));
      const home = mainPart();
      commit([[part.id, null], ...(staying.length === 0 ? [] : [[home.id, settled(home, [...home.tabs, ...staying], staying[0]?.id ?? home.active, home.layout)] as const])], withClosed(closed, gone.reverse()));
    },
    touch(window) {
      if (!isRemoteWindow(window)) return () => {};
      const at = now();
      const part = partOf(window);
      connected.set(window, (connected.get(window) ?? 0) + 1);
      const stale = parts.filter((item) => !connected.has(item.id) && isRemoteWindow(item.id) && at - (item.usedAt ?? 0) > remoteKeptMs(item.id, item.tabs));
      const tab = newTabOf();
      const next: Part = part === undefined ? { id: window, tabs: [tab], active: tab.id, layout: { kind: 'group', id: randomUUID(), tabs: [tab.id], active: tab.id }, preset: null, panels: shownPanels, usedAt: at } : { ...part, usedAt: at };
      commit([...stale.map((item) => [item.id, null] as const), [window, next]]);
      return () => {
        const count = (connected.get(window) ?? 1) - 1;
        if (count > 0) return void connected.set(window, count);
        connected.delete(window);
        parts = parts.map((item) => (item.id === window ? { ...item, usedAt: now() } : item));
      };
    },
    openPreset(preset) {
      const open = parts.find((part) => part.preset === preset.id);
      if (open !== undefined) return open.id;
      const id = randomUUID();
      const ids = new Map<string, string>();
      const tabs: Tab[] = [];
      const changed = new Map<string, Part | null>();
      for (const saved of preset.state.tabs) {
        if (saved.sessionId !== null && !exists(saved.sessionId)) continue;
        const held = saved.sessionId === null ? undefined : holder(saved.sessionId, mainWindow);
        if (held === undefined) {
          const tab = freshTab(saved);
          ids.set(saved.id, tab.id);
          tabs.push(tab);
          continue;
        }
        const from = changed.has(held.part.id) ? changed.get(held.part.id) : held.part;
        if (from == null) continue;
        changed.set(held.part.id, leave(from, held.tab.id)[1]);
        ids.set(saved.id, held.tab.id);
        tabs.push({ ...held.tab, page: saved.page, locked: saved.locked === true });
      }
      const kept = tabs.length === 0 ? [newTabOf()] : tabs;
      const part: Part = { id, tabs: [], active: '', layout: { kind: 'group', id: randomUUID(), tabs: [], active: '' }, preset: preset.id, panels: preset.state.panels };
      const layout = renamed(preset.state.layout, ids, randomUUID);
      commit([...changed.entries(), [id, arranged(part, kept, ids.get(preset.state.active) ?? kept[0]?.id ?? '', layout, undefined)]]);
      return id;
    },
    snapshot(window) {
      const part = partOf(window);
      if (part === undefined || isRemoteWindow(part.id)) return null;
      return { tabs: part.tabs.filter((tab) => !incognito(tab)).map((tab) => ({ id: tab.id, sessionId: tab.sessionId, page: tab.page, locked: tab.locked === true })), active: part.active, layout: part.layout };
    },
    setPreset(window, preset) {
      if (window !== null && isRemoteWindow(window)) return;
      const changes = parts.flatMap((part): Array<readonly [string, Part]> => {
        const next = part.id === window && part.id !== mainWindow ? preset : part.preset === preset ? null : part.preset;
        return next === part.preset ? [] : [[part.id, { ...part, preset: next }]];
      });
      if (changes.length > 0) commit(changes);
    },
    onFront(listener) {
      fronts.add(listener);
      return () => fronts.delete(listener);
    },
  };
}
