import { runOwnerPrefix, terminalPageOf, type Tab, type TabPage } from '@harness/protocol/tabs';
import type { Terminals } from './terminals.ts';

const ownersOf = (pages: ReadonlyArray<TabPage | null>): string[] => pages.flatMap((page) => terminalPageOf(page)?.owner ?? []);

export const shownRuns = (tabs: readonly Tab[]): string[] => ownersOf(tabs.map((tab) => tab.page));

export function endLooseRuns(pages: readonly TabPage[], terminals: Pick<Terminals, 'state' | 'endOwner'>): void {
  const kept = new Set(ownersOf(pages));
  const owners = new Set(terminals.state().terminals.map((terminal) => terminal.sessionId));
  for (const owner of owners) if (owner.startsWith(runOwnerPrefix) && !kept.has(owner)) terminals.endOwner(owner);
}
