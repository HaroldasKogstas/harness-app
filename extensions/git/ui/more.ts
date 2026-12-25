import type { MenuEntry } from '@harness/extension-api';

export function moreMenu(groups: readonly MenuEntry[][]): MenuEntry[] {
  const kept = groups.filter((group) => group.length > 0);
  return kept.length === 0 ? [] : [{ id: 'more', label: 'More', groups: kept }];
}
