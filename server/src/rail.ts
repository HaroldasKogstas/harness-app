import type { DatabaseSync } from 'node:sqlite';
import type { RailState } from '@harness/protocol';
import { defaultRailParts, mapPart } from '@harness/protocol/settings';
import { callEach } from './listeners.ts';

export type RailStore = {
  get(): RailState;
  set(change: Partial<RailState>): void;
  subscribe(listener: (state: RailState) => void): () => void;
};

const textList = (value: unknown): string[] | null => {
  try {
    const parsed: unknown = JSON.parse(String(value));
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : null;
  } catch {
    return null;
  }
};

const widthList = (value: unknown): Array<number | null> => {
  try {
    const parsed: unknown = JSON.parse(String(value));
    return Array.isArray(parsed) ? parsed.map((item) => (typeof item === 'number' && item > 0 ? item : null)) : [];
  } catch {
    return [];
  }
};

const heightMap = (value: unknown): Record<string, number> => {
  try {
    const parsed: unknown = JSON.parse(String(value));
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, number] => typeof entry[1] === 'number' && entry[1] > 0)) : {};
  } catch {
    return {};
  }
};

export function openRailState(db: DatabaseSync): RailStore {
  const select = db.prepare('SELECT hidden, collapsed, width, sidebar_width, sidebar_hidden, tab, parts, columns, overlay_width, parts_seen, heights, parts_in_layout, status_hidden, page_rail_hidden FROM rail_state WHERE id = 1');
  const upsert = db.prepare(
    'INSERT INTO rail_state (id, hidden, collapsed, width, sidebar_width, sidebar_hidden, parts, columns, overlay_width, parts_seen, heights, parts_in_layout, status_hidden, page_rail_hidden) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET hidden = excluded.hidden, collapsed = excluded.collapsed, width = excluded.width, sidebar_width = excluded.sidebar_width, sidebar_hidden = excluded.sidebar_hidden, parts = excluded.parts, columns = excluded.columns, overlay_width = excluded.overlay_width, parts_seen = excluded.parts_seen, heights = excluded.heights, parts_in_layout = excluded.parts_in_layout, status_hidden = excluded.status_hidden, page_rail_hidden = excluded.page_rail_hidden',
  );
  const seenOf = (row: Record<string, unknown> | undefined): string[] => (row?.parts_seen == null ? null : textList(row.parts_seen)) ?? ['info', mapPart];
  const widthOf = (value: unknown): number | null => (value == null ? null : Number(value));
  const listeners = new Set<(state: RailState) => void>();
  const get = (): RailState => {
    const row = select.get();
    const parts = row?.parts == null ? null : textList(row.parts);
    const before = row?.columns == null;
    const stored = parts === null ? (row?.tab == null ? defaultRailParts : [String(row.tab)]) : before && !parts.includes(mapPart) ? [...parts, mapPart] : parts;
    const seen = seenOf(row);
    return {
      hidden: Number(row?.hidden ?? 0) === 1,
      collapsed: textList(row?.collapsed ?? '[]') ?? [],
      width: widthOf(row?.width),
      sidebarWidth: widthOf(row?.sidebar_width),
      sidebarHidden: Number(row?.sidebar_hidden ?? 0) === 1,
      statusHidden: Number(row?.status_hidden ?? 0) === 1,
      pageHidden: Number(row?.page_rail_hidden ?? 1) === 1,
      parts: [...stored, ...defaultRailParts.filter((id) => !seen.includes(id) && !stored.includes(id))],
      partsInLayout: row === undefined || Number(row.parts_in_layout ?? 0) === 1,
      columns: widthList(row?.columns ?? '[]'),
      overlayWidth: widthOf(row?.overlay_width),
      heights: heightMap(row?.heights ?? '{}'),
    };
  };
  return {
    get,
    set(change) {
      const next = { ...get(), ...change };
      const seen = [...new Set([...seenOf(select.get()), ...defaultRailParts])];
      upsert.run(next.hidden ? 1 : 0, JSON.stringify(next.collapsed), next.width, next.sidebarWidth, next.sidebarHidden ? 1 : 0, JSON.stringify(next.parts), JSON.stringify(next.columns), next.overlayWidth, JSON.stringify(seen), JSON.stringify(next.heights), next.partsInLayout ? 1 : 0, next.statusHidden ? 1 : 0, next.pageHidden ? 1 : 0);
      callEach(listeners, [next]);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
