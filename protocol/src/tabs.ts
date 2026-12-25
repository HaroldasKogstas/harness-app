import { z } from 'zod';
import type { AppIcon } from './app-icons.ts';
import { Shell } from './settings.ts';
import { SplitNode } from './tab-groups.ts';
import { DeviceId, isRemoteWindow, PeerSessionId, RemoteAt, RemoteFolder, RemoteForm, RemotePage, RemoteView } from './devices.ts';

export const TabPage = z.object({ id: z.string().min(1), state: z.unknown().optional() });

export type TabPage = z.infer<typeof TabPage>;

export type Tab = { id: string; sessionId: string | null; page: TabPage | null; locked?: boolean };

export type TabKind = 'session' | 'page' | 'new-session';

export function tabKind(tab: Pick<Tab, 'sessionId' | 'page'>): TabKind {
  if (tab.page !== null && tab.page.id !== 'new-session') return 'page';
  return tab.sessionId === null || tab.page !== null ? 'new-session' : 'session';
}

export const railOfPages = (shown: ReadonlyArray<Pick<Tab, 'sessionId' | 'page'>>): boolean => shown.length > 0 && !shown.some(showsSession);

export const tabOwnsDraft =(tab: Pick<Tab, 'sessionId' | 'page'>): boolean => tab.sessionId === null || tabKind(tab) === 'new-session';

export type ClosedTab = Tab & { closedAt: number; window?: string; group?: string; index?: number };

export type TabsState = { tabs: Tab[]; active: string; closed: ClosedTab[]; layout?: SplitNode };

export const closedTabsKept = 25;

export const historySteps = 50;

export const terminalPage = 'terminal';

export const runOwnerPrefix = 'run:';

export const TerminalPageState = z.object({ owner: z.string().startsWith(runOwnerPrefix), folder: z.string().min(1), project: z.string().nullable().catch(null), command: z.string().catch(''), shell: Shell.catch('powershell') });

export type TerminalPageState = z.infer<typeof TerminalPageState>;

export function terminalPageOf(page: TabPage | null | undefined): TerminalPageState | null {
  if (page?.id !== terminalPage) return null;
  const parsed = TerminalPageState.safeParse(page.state ?? {});
  return parsed.success ? parsed.data : null;
}

export const mainWindow = 'main';

export const realmOf = (window: string): string => (isRemoteWindow(window) ? window : mainWindow);

export const sameRealm = (a: string, b: string): boolean => realmOf(a) === realmOf(b);

export const remoteWindowKeptMs = 30 * 24 * 60 * 60 * 1000;

export const remotePage = 'remote';

export const RemoteTabState = z.object({
  device: DeviceId,
  view: RemoteView,
  sessionId: PeerSessionId.optional(),
  at: RemoteAt.optional(),
  page: RemotePage.optional(),
  folder: RemoteFolder.optional(),
  place: RemoteFolder.optional(),
  fresh: z.boolean().optional(),
  form: RemoteForm.optional(),
  terminal: RemoteForm.optional(),
  round: z.number().int().optional(),
  title: z.string().max(300).optional(),
  project: z.string().max(300).optional(),
});

export type RemoteTabState = z.infer<typeof RemoteTabState>;

export function remoteTabOf(page: TabPage | null | undefined): RemoteTabState | null {
  if (page?.id !== remotePage) return null;
  const parsed = RemoteTabState.safeParse(page.state ?? {});
  return parsed.success ? parsed.data : null;
}

export function showsSession(tab: Pick<Tab, 'sessionId' | 'page'>): boolean {
  if (tabKind(tab) !== 'page' || tab.page?.id === terminalPage) return true;
  const remote = remoteTabOf(tab.page);
  return remote?.view === 'session' || (remote?.view === 'page' && remote.page === 'new-session');
}

export const sameRemoteTab = (a: RemoteTabState, b: RemoteTabState): boolean => a.device === b.device && a.view === b.view && (a.view === 'page' || (a.sessionId ?? null) === (b.sessionId ?? null)) && (a.page ?? null) === (b.page ?? null) && (a.form ?? null) === (b.form ?? null) && (a.terminal ?? null) === (b.terminal ?? null);

const placedPage = (state: RemoteTabState): boolean => state.view === 'page' && state.page !== 'new-session';

export function placedAgain(remote: RemoteTabState, state: RemoteTabState): RemoteTabState {
  const round = { round: (remote.round ?? 0) + 1 };
  if (state.view === 'session') return state.at === undefined ? remote : { ...remote, at: state.at, ...round };
  if (placedPage(state)) return state.sessionId === undefined && state.folder === undefined ? remote : { ...state, ...round, ...(remote.title === undefined ? {} : { title: remote.title }) };
  return state.folder === undefined || remote.folder === state.folder ? remote : { ...remote, folder: state.folder };
}

export function placeless(state: RemoteTabState): RemoteTabState {
  if (state.view === 'session' ? state.at === undefined : !placedPage(state) || (state.sessionId === undefined && state.folder === undefined)) return state;
  const { at: _at, folder: _folder, sessionId, ...rest } = state;
  return state.view === 'session' && sessionId !== undefined ? { ...rest, sessionId } : rest;
}

const closedWindow = (tab: ClosedTab): string => tab.window ?? mainWindow;

export const closedOf = (closed: readonly ClosedTab[], window: string): ClosedTab[] => closed.filter((tab) => closedWindow(tab) === window);

export function withClosed(closed: readonly ClosedTab[], added: readonly ClosedTab[]): ClosedTab[] {
  const counts = new Map<string, number>();
  return [...added, ...closed].filter((tab) => {
    const count = counts.get(closedWindow(tab)) ?? 0;
    counts.set(closedWindow(tab), count + 1);
    return count < closedTabsKept;
  });
}

export function lastClosed(closed: readonly ClosedTab[], window: string, exists: (sessionId: string) => boolean): { tab: ClosedTab | undefined; rest: ClosedTab[] } {
  const gone = (tab: ClosedTab): boolean => closedWindow(tab) === window && tab.sessionId !== null && tabKind(tab) === 'session' && !exists(tab.sessionId);
  const tab = closedOf(closed, window).find((item) => !gone(item));
  return { tab, rest: closed.filter((item) => item !== tab && !gone(item)) };
}

export type WindowPlace = { x: number; y: number; width: number; height: number };

export type WindowInfo = { id: string; preset: string | null; place?: WindowPlace };

export const Panels = z.object({ sidebarHidden: z.boolean(), railHidden: z.boolean(), statusHidden: z.boolean().default(false), pageRailHidden: z.boolean().default(true) });

export type Panels = z.infer<typeof Panels>;

export const PresetState = z.object({
  tabs: z.array(z.object({ id: z.string().min(1), sessionId: z.string().nullable(), page: TabPage.nullable(), locked: z.boolean().optional() })),
  active: z.string(),
  layout: SplitNode,
  panels: Panels,
});

export type PresetState = z.infer<typeof PresetState>;

export type WindowPreset = { id: string; name: string; state: PresetState; icon: AppIcon };

export const gitPreset: WindowPreset = {
  id: 'git',
  name: 'Harness - Git',
  icon: 'git',
  state: { tabs: [{ id: 'git', sessionId: null, page: { id: 'git.main' } }], active: 'git', layout: { kind: 'group', id: 'git', tabs: ['git'], active: 'git' }, panels: { sidebarHidden: true, railHidden: true, statusHidden: true, pageRailHidden: true } },
};
