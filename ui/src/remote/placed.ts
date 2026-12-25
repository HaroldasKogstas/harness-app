import type { TabPage, TabsState } from '@harness/protocol/tabs';

export type Placing = { session: string } | { page: TabPage };

const activeOf = (state: TabsState) => state.tabs.find((tab) => tab.id === state.active);

export function placedIn(state: TabsState, placing: Placing): TabsState {
  const active = 'session' in placing ? (state.tabs.find((tab) => tab.sessionId === placing.session)?.id ?? state.active) : state.active;
  const shown = 'session' in placing ? { sessionId: placing.session, page: null } : { page: placing.page };
  return { ...state, active, tabs: state.tabs.map((tab) => (tab.id === active ? { ...tab, ...shown } : tab)) };
}

export function showsPlaced(state: TabsState, placing: Placing): boolean {
  const tab = activeOf(state);
  return 'session' in placing ? tab?.sessionId === placing.session && tab.page === null : tab?.page?.id === placing.page.id;
}

export type PageAhead = { page: TabPage; until: number };

export function pageKept(state: TabsState, ahead: PageAhead, now: number): boolean {
  const page = activeOf(state)?.page;
  return now < ahead.until && page?.id === ahead.page.id && JSON.stringify(page.state) !== JSON.stringify(ahead.page.state);
}

export const placingMessage = (placing: Placing): { type: 'open-session'; sessionId: string } | { type: 'tab-page'; page: TabPage } => ('session' in placing ? { type: 'open-session', sessionId: placing.session } : { type: 'tab-page', page: placing.page });
