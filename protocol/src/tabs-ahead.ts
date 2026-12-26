import type { ClientMessage } from './index.ts';
import { newSessionStateOf } from './launch.ts';
import { phoneFilesPage } from './phone-files.ts';
import { remoteTabStateOf } from './remote-frame.ts';
import { arrange, groupOf, layoutOf, removeTab, type SplitNode } from './tab-groups.ts';
import { placedAgain, remotePage, remoteTabOf, sameRemoteTab, terminalPage, type Tab, type TabPage, type TabsState } from './tabs.ts';

export const manyPages: ReadonlySet<string> = new Set(['new-session', terminalPage, remotePage, phoneFilesPage]);

const kinds: ReadonlySet<ClientMessage['type']> = new Set<ClientMessage['type']>(['tab-activate', 'tab-lock', 'tab-close', 'tab-page', 'tab-page-state', 'open-session', 'open-remote']);

export const showsAhead = (message: ClientMessage): boolean => kinds.has(message.type);

export function lateStep(message: ClientMessage, folder: string | null, newId: string): ClientMessage {
  if (message.type === 'open-session' || message.type === 'open-remote' || message.type === 'tab-page') return { ...message, newId };
  if (message.type === 'tab-new') return { type: 'tab-page', newId, newTab: true, page: { id: 'new-session', state: { ...newSessionStateOf(undefined), folder } } };
  if (message.type !== 'tab-new-session' || message.incognito === true) return message;
  const { newTab, folder: given, mode, worktree, worktreeFolder, text } = message;
  const place = given === undefined ? {} : worktree === true ? { worktree } : worktreeFolder === undefined ? {} : { worktreeFolder };
  return { type: 'tab-page', newId, newTab, text, page: { id: 'new-session', state: { ...newSessionStateOf(undefined), folder: given ?? folder, ...(mode === undefined ? {} : { mode }), ...place } } };
}

export function tabsAhead(from: TabsState, steps: readonly ClientMessage[], stays: (tab: Pick<Tab, 'sessionId' | 'page'>) => boolean): TabsState {
  const cameFrom = new Map<string, string>();

  const show = (state: TabsState, tabs: Tab[], active: string, layout: SplitNode | null = layoutOf(state)): TabsState => ({ ...state, ...arrange(tabs, active, layout, groupOf(layoutOf(state), state.active)?.id, () => crypto.randomUUID()) });

  const change = (state: TabsState, id: string, step: Partial<Tab>): TabsState => show(state, state.tabs.map((tab) => (tab.id === id ? { ...tab, ...step } : tab)), state.active);

  const activate = (state: TabsState, id: string): TabsState => {
    if (id !== state.active) cameFrom.clear();
    return show(state, state.tabs, id);
  };

  const append = (state: TabsState, newId: string | undefined, step: Pick<Tab, 'sessionId' | 'page'>): TabsState => {
    if (newId === undefined) return state;
    cameFrom.set(newId, state.active);
    return show(state, [...state.tabs, { id: newId, ...step, locked: false }], newId);
  };

  const inPlace = (tab: Tab | undefined, newTab: boolean | undefined, page?: TabPage): tab is Tab => tab !== undefined && newTab !== true && !stays(tab) && (tab.locked !== true || (page !== undefined && tab.page?.id === page.id));

  function close(state: TabsState, tab: Tab | undefined, next?: string): TabsState {
    if (tab === undefined || state.tabs.length < 2 || stays(tab)) return state;
    const removed = removeTab(layoutOf(state), tab.id, next);
    const rest = state.tabs.filter((item) => item.id !== tab.id);
    const back = rest.find((item) => item.id === cameFrom.get(tab.id))?.id;
    cameFrom.delete(tab.id);
    return show(state, rest, tab.id === state.active ? (back ?? removed.next ?? rest[0]?.id ?? '') : state.active, removed.node);
  }

  function openSession(state: TabsState, message: Extract<ClientMessage, { type: 'open-session' }>): TabsState {
    if (message.target !== undefined) return state;
    const step = { sessionId: message.sessionId, page: null };
    const own = state.tabs.find((tab) => tab.sessionId === message.sessionId);
    if (own !== undefined) return activate(own.page === null ? state : change(state, own.id, step), own.id);
    const active = state.tabs.find((tab) => tab.id === state.active);
    return inPlace(active, message.newTab === true || stays(step)) ? change(state, active.id, step) : append(state, message.newId, step);
  }

  function openPage(state: TabsState, { page, newTab, newId }: Extract<ClientMessage, { type: 'tab-page' }>): TabsState {
    const active = state.tabs.find((tab) => tab.id === state.active);
    if (newTab !== true && page.state === undefined && active?.page?.id === page.id && !manyPages.has(page.id)) return state;
    if (inPlace(active, newTab, page)) return change(state, active.id, { page });
    const open = newTab === true || manyPages.has(page.id) ? undefined : state.tabs.find((tab) => tab.page?.id === page.id);
    if (open === undefined) return append(state, newId, { sessionId: null, page });
    return activate(page.state === undefined ? state : change(state, open.id, { page }), open.id);
  }

  function openRemote(state: TabsState, message: Extract<ClientMessage, { type: 'open-remote' }>): TabsState {
    const next = remoteTabStateOf(message);
    if (next === null || message.here !== undefined || message.target !== undefined) return state;
    for (const tab of state.tabs) {
      const shown = remoteTabOf(tab.page);
      if (shown !== null && sameRemoteTab(shown, next)) return activate(change(state, tab.id, { page: { id: remotePage, state: placedAgain(shown, next) } }), tab.id);
    }
    const step = { sessionId: null, page: { id: remotePage, state: next } };
    const active = state.tabs.find((tab) => tab.id === state.active);
    return message.newTab === false && inPlace(active, false) ? change(state, active.id, step) : append(state, message.newId, step);
  }

  return steps.reduce((state, message) => {
    const tab = 'tab' in message ? state.tabs.find((item) => item.id === message.tab) : undefined;
    if (message.type === 'open-session') return openSession(state, message);
    if (message.type === 'tab-page') return openPage(state, message);
    if (message.type === 'open-remote') return openRemote(state, message);
    if (tab === undefined) return state;
    if (message.type === 'tab-activate') return activate(state, tab.id);
    if (message.type === 'tab-lock') return change(state, tab.id, { locked: message.locked });
    if (message.type === 'tab-close') return close(state, tab, message.next);
    if (message.type !== 'tab-page-state' || (tab.page === null && tab.sessionId !== null) || (message.page ?? tab.page?.id ?? 'new-session') !== (tab.page?.id ?? 'new-session')) return state;
    return change(state, tab.id, { page: { id: tab.page?.id ?? 'new-session', state: message.state } });
  }, from);
}
