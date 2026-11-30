import { z } from 'zod';
import type { AppIcon } from './app-icons.ts';
import { Shell } from './settings.ts';
import { SplitNode } from './tab-groups.ts';

export const TabPage = z.object({ id: z.string().min(1), state: z.unknown().optional() });

export type TabPage = z.infer<typeof TabPage>;

export type Tab = { id: string; sessionId: string | null; page: TabPage | null; locked?: boolean };

export type TabKind = 'session' | 'page' | 'new-session';

export function tabKind(tab: Pick<Tab, 'sessionId' | 'page'>): TabKind {
  if (tab.page !== null && tab.page.id !== 'new-session') return 'page';
  return tab.sessionId === null || tab.page !== null ? 'new-session' : 'session';
}

export const showsSession = (tab: Pick<Tab, 'sessionId' | 'page'>): boolean => tabKind(tab) !== 'page' || tab.page?.id === terminalPage;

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
