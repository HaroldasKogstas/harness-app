import type { RailState } from '@harness/protocol';
import { defaultRailParts } from '@harness/protocol/settings';
import { remote, windowId } from './bridge.ts';

const standard: RailState = { hidden: false, collapsed: [], width: null, sidebarWidth: null, sidebarHidden: false, statusHidden: false, pageHidden: true, parts: defaultRailParts, partsInLayout: true, columns: [], overlayWidth: null, heights: {} };

const key = `harness.panels.${windowId}`;

const sized = (value: unknown): number | null => (typeof value === 'number' && value > 0 ? value : null);

export function firstRail(): RailState {
  if (remote !== null) return standard;
  try {
    const kept = JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<RailState>;
    return { ...standard, hidden: kept.hidden === true, sidebarHidden: kept.sidebarHidden === true, statusHidden: kept.statusHidden === true, pageHidden: kept.pageHidden !== false, width: sized(kept.width), sidebarWidth: sized(kept.sidebarWidth) };
  } catch {
    return standard;
  }
}

export function keepRail({ hidden, sidebarHidden, statusHidden, pageHidden, width, sidebarWidth }: RailState): void {
  if (remote !== null) return;
  try {
    localStorage.setItem(key, JSON.stringify({ hidden, sidebarHidden, statusHidden, pageHidden, width, sidebarWidth }));
  } catch {}
}
