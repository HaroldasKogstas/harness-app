import { newSessionStateOf } from '@harness/protocol/launch';
import type { Tab } from '@harness/protocol/tabs';
import type { TabStore } from '../tabs.ts';
import type { PromptTab } from './merge.ts';

export function promptTabs(tabs: Pick<TabStore, 'all' | 'windows' | 'state' | 'historyPages'>, startFolder: (state: unknown) => string): Map<string, PromptTab> {
  const folderOf = (tab: Tab): string => {
    const state = [tab.page, ...tabs.historyPages(tab.id)].find((item) => item?.id === 'new-session')?.state;
    return newSessionStateOf(state).folder ?? startFolder(state);
  };
  const found = new Map<string, PromptTab>();
  for (const window of tabs.windows()) for (const tab of tabs.state(window.id).closed) found.set(tab.id, { open: false, folder: folderOf(tab), closedAt: tab.closedAt });
  for (const tab of tabs.all()) found.set(tab.id, { open: true, folder: folderOf(tab), closedAt: null });
  return found;
}
