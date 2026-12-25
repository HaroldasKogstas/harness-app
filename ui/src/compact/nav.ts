import { createContext, useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { remoteTabOf, tabKind, type Tab } from '@harness/protocol/tabs';
import { phoneApp } from '../bridge.ts';
import { peerKey } from '../devices/sidebar.ts';
import { closeTopPopup, popupCount, watchPopups } from '../popups.ts';
import { useBackTrap } from './back.ts';

export type Screen = 'list' | 'view';

export type Pending = { title: string; sub: string | null; to: string; nav: boolean; bare?: boolean; marks?: ReactNode };

export type NavState = { screen: Screen; key: string | null; pending: Pending | null; trail: readonly string[]; next: 'jump' | 'back' | 'stay' | null; turn: number; entry: boolean };

export type NavEvent = { do: 'key'; key: string | null } | { do: 'open'; pending: Pending | null; jump: boolean; deep?: boolean } | { do: 'touch'; screen: Screen } | { do: 'gone'; views: readonly string[] } | { do: 'stay' | 'calm' | 'list' | 'back' };

const trailLimit = 20;

export const formView = 'new-session';

export const searchPage = 'search.main';

export function phoneViewOf(tab: Pick<Tab, 'sessionId' | 'page'>): string {
  const kind = tabKind(tab);
  if (kind === 'session') return tab.sessionId ?? '';
  if (kind === 'new-session') return formView;
  const remote = remoteTabOf(tab.page);
  if (remote === null) return tab.page?.id ?? '';
  return remote.view === 'page' || remote.sessionId === undefined ? `${remote.device}:${remote.page ?? ''}` : peerKey(remote.device, remote.sessionId);
}

export const tabIn = (key: string): string => key.slice(0, key.indexOf('|'));

export const opensChat = (pending: Pending): boolean => !pending.nav && pending.bare !== true && pending.to !== formView;

export const barSub = (project: string | null | undefined, pc: string | null | undefined): string => [project === pc ? null : project, pc].filter((part) => part != null && part !== '').join(' · ');

export const viewIn = (key: string): string => key.slice(key.indexOf('|') + 1);

export const navStart = (one: boolean, key: string | null, first: string | null, before: string | null): NavState => ({
  screen: one && first === null && before !== 'view' ? 'list' : 'view',
  key,
  pending: first === null ? null : { title: '', sub: null, to: first, nav: false },
  trail: [],
  next: first === null ? null : 'jump',
  turn: 0,
  entry: false,
});

export function navStep(state: NavState, event: NavEvent): NavState {
  switch (event.do) {
    case 'key': {
      if (event.key === state.key) return state;
      if (state.key === null && event.key !== null && state.pending !== null && viewIn(event.key) !== state.pending.to) return { ...state, key: event.key };
      const next = { ...state, key: event.key, next: null, pending: null };
      if (state.key === null || event.key === null || state.next === 'stay') return next;
      if (state.screen === 'list' && viewIn(state.key) === formView && tabIn(state.key) === tabIn(event.key)) return next;
      const turn = state.turn + 1;
      if (state.next === 'back') return { ...next, screen: 'view', turn };
      const from = state.next === 'jump' || state.screen === 'list' || viewIn(state.key) === formView ? [] : [...state.trail, state.key].slice(-trailLimit);
      return { ...next, screen: 'view', trail: from, turn, entry: state.screen === 'list' || (state.entry && (state.next === 'jump' || from.length > 0)) };
    }
    case 'open': {
      const listed = state.screen === 'list';
      const jump = event.jump || (listed && event.pending !== null);
      return { ...state, screen: 'view', pending: event.pending, trail: jump || listed ? [] : state.trail, next: jump ? 'jump' : null, turn: state.turn + 1, entry: listed ? event.deep === true : !jump && state.entry };
    }
    case 'stay':
      return { ...state, trail: [], next: 'stay' };
    case 'calm':
      return { ...state, pending: null };
    case 'list':
      return { ...state, screen: 'list', pending: null, trail: [], next: state.pending === null ? null : 'stay', entry: false };
    case 'gone': {
      const stays = (key: string): boolean => !event.views.includes(viewIn(key));
      return state.key === null || stays(state.key) ? { ...state, trail: state.trail.filter(stays) } : { ...state, screen: 'list', pending: null, trail: [], next: 'stay', entry: false };
    }
    case 'touch':
      return state.screen === event.screen ? state : { ...state, screen: event.screen };
    case 'back':
      return state.trail.length === 0 ? { ...state, screen: 'list', pending: null, next: state.pending === null ? null : 'stay', entry: false } : { ...state, trail: state.trail.slice(0, -1), next: 'back' };
  }
}

export type PhoneNext = { title: string; sub?: string | null; to: string; nav?: boolean; bare?: boolean; deep?: boolean };

export type PhoneGo = { open(next: PhoneNext & { marks?: ReactNode }): void; show(): void; stay(): void; list(): void };

export const PhoneGoContext = createContext<PhoneGo | null>(null);

let viewWaits = false;

export const phoneViewWaits = (): boolean => viewWaits;

export type PhoneNav = { screen: Screen; pending: Pending | null; waits: Pending | null; deep: boolean; turn: number; touch(screen: Screen): void; back(): void; go: PhoneGo };

const lateMs = 8000;

const pairWaitMs = 150;

const screenKey = 'harness-phone-screen';

export function storageOf(kind: 'localStorage' | 'sessionStorage'): Storage | null {
  try {
    return window[kind];
  } catch {
    return null;
  }
}

function keptScreen(): string | null {
  const own = storageOf('sessionStorage')?.getItem(screenKey) ?? null;
  const app = phoneApp();
  return own !== null || app === undefined || app.again?.() === false ? own : (storageOf('localStorage')?.getItem(screenKey) ?? null);
}

function keepScreen(screen: Screen): void {
  storageOf('sessionStorage')?.setItem(screenKey, screen);
  if (phoneApp() !== undefined) storageOf('localStorage')?.setItem(screenKey, screen);
}

const showEvent = 'harness-phone-show';

const againEvent = 'harness-phone-again';

const goneEvent = 'harness-phone-gone';

const listEvent = 'harness-phone-list';

let openedIn: Event | undefined;

export const phoneOpened = (): boolean => openedIn !== undefined && openedIn === window.event;

export function showOnPhone(next: PhoneNext): void {
  const event = window.event;
  window.dispatchEvent(new CustomEvent(showEvent, { detail: next }));
  openedIn = event;
}

export const showAgainOnPhone = (): void => void window.dispatchEvent(new Event(againEvent));

export const listOnPhone = (): void => void window.dispatchEvent(new Event(listEvent));

export const goneOnPhone = (views: readonly string[]): void => void window.dispatchEvent(new CustomEvent(goneEvent, { detail: views }));

export function usePhoneNav({ one, pair, viewKey, chat = true, first, off = false, trap, above, onBack, clear = null }: { one: boolean; pair: boolean; viewKey: string | null; chat?: boolean | undefined; first: string | null; off?: boolean; trap: boolean; above?: (() => void) | undefined; onBack(tab: string): boolean; clear?: (() => void) | null }): PhoneNav {
  const [state, send] = useReducer(navStep, null, () => navStart(one, viewKey, first, keptScreen()));
  useEffect(() => {
    if (pair && !chat) send({ do: 'touch', screen: 'view' });
    send({ do: 'key', key: viewKey });
  }, [viewKey]);
  useEffect(() => {
    if (one) keepScreen(state.screen);
  }, [one, state.screen]);
  const waits = (one || pair) && state.key === viewKey ? state.pending : null;
  const [late, setLate] = useState<Pending | null>(null);
  const pending = one || late === waits ? waits : null;
  useEffect(() => {
    if (waits === null) return;
    viewWaits = true;
    const shown = window.setTimeout(() => setLate(waits), pairWaitMs);
    return () => {
      viewWaits = false;
      window.clearTimeout(shown);
    };
  }, [waits]);
  useEffect(() => {
    if (waits === null || off) return;
    const timer = window.setTimeout(() => send({ do: one && now.current.state.next === 'jump' ? 'list' : 'calm' }), lateMs);
    return () => window.clearTimeout(timer);
  }, [one, waits, off]);
  const over = one && state.screen === 'list' ? undefined : above;
  const now = useRef({ one, viewKey, onBack, state, waits, over });
  now.current = { one, viewKey, onBack, state, waits, over };
  const layered = one ? state.screen === 'view' : over !== undefined || (pair && (state.trail.length > 0 || waits !== null));
  const back = useCallback(() => {
    if (now.current.waits !== null && (!now.current.one || now.current.state.next !== 'jump')) return send({ do: 'calm' });
    if (now.current.over !== undefined) return now.current.over();
    const { trail } = now.current.state;
    const from = trail.at(-1);
    if (from !== undefined && !now.current.onBack(tabIn(from))) send({ do: 'list' });
    else send({ do: 'back' });
  }, []);
  const popups = useSyncExternalStore(watchPopups, popupCount);
  const clears = clear !== null && (one || pair) && !layered;
  useBackTrap(trap, popups + (layered || clears ? 1 : 0), () => {
    if (closeTopPopup()) return;
    if (layered) back();
    else if (clears) clear();
  });
  const go = useMemo<PhoneGo>(
    () => ({
      open({ title, sub = null, to, nav = false, bare = false, deep = false, marks }) {
        openedIn = window.event;
        const { one: single, viewKey: key } = now.current;
        const jump = key !== null && viewIn(key) !== to;
        const stacks = !single && (nav || bare || to === formView);
        if (stacks) send({ do: 'touch', screen: 'view' });
        send({ do: 'open', pending: jump ? { title, sub, to, nav, bare, marks } : null, jump: jump && !stacks && !deep, deep });
      },
      show: () => send({ do: 'open', pending: null, jump: false, deep: true }),
      stay: () => send({ do: 'stay' }),
      list: () => send({ do: 'list' }),
    }),
    [],
  );
  useEffect(() => {
    const show = (event: Event): void => go.open((event as CustomEvent<PhoneNext>).detail);
    const gone = (event: Event): void => send({ do: 'gone', views: (event as CustomEvent<readonly string[]>).detail });
    window.addEventListener(showEvent, show);
    window.addEventListener(againEvent, go.show);
    window.addEventListener(listEvent, go.list);
    window.addEventListener(goneEvent, gone);
    return () => {
      window.removeEventListener(showEvent, show);
      window.removeEventListener(againEvent, go.show);
      window.removeEventListener(listEvent, go.list);
      window.removeEventListener(goneEvent, gone);
    };
  }, [go]);
  const touch = useCallback((screen: Screen) => send({ do: 'touch', screen }), []);
  return { screen: state.screen, pending, waits, deep: state.trail.length > 0 || over !== undefined || (waits !== null && state.next !== 'jump') || (one && state.entry), turn: state.turn, touch, back, go };
}
