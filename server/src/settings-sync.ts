import type { DatabaseSync } from 'node:sqlite';
import type { ShareSet } from '@harness/protocol/devices';
import type { Log } from '@harness/protocol/log';
import type { SchemaOf } from '@harness/protocol/settings-copy';
import { newer, SyncEntry, syncAllowed, syncChanges, syncGroupOf, syncGroups, syncIdLimit, syncKeyOf, syncOn, syncValueLimit, syncValues, withSynced } from '@harness/protocol/settings-sync';
import { callEach } from './listeners.ts';
import type { SettingsSource, SettingsWatcher } from './settings.ts';

export const settleMs = 1_500;

export const itemLimit = 5_000;

export type SyncNews = { ids: ReadonlySet<string> | null; from: string | null };

export type SettingsSync = {
  entries(ids: ReadonlySet<string> | null): SyncEntry[];
  take(from: string, entries: readonly SyncEntry[], shares: ShareSet): void;
  wants(shares: ShareSet): string | null;
  subscribe(listener: (news: SyncNews) => void): () => void;
  close(): void;
};

export type SettingsSyncOptions = {
  db: DatabaseSync;
  settings: Pick<SettingsWatcher, 'current' | 'picked' | 'refused' | 'change' | 'subscribe'>;
  self: () => string;
  extensionSchema: SchemaOf;
  log: Log;
  now?: () => number;
  settleMs?: number;
};

export function openSettingsSync(options: SettingsSyncOptions): SettingsSync {
  const now = options.now ?? Date.now;
  const { settings } = options;
  const upsert = options.db.prepare('INSERT INTO settings_sync (item, at, device_id, value) VALUES (?, ?, ?, ?) ON CONFLICT (item) DO UPDATE SET at = excluded.at, device_id = excluded.device_id, value = excluded.value');
  const remove = options.db.prepare('DELETE FROM settings_sync WHERE item = ?');
  const rows = new Map<string, SyncEntry>();
  const pending = new Map<string, SyncEntry | undefined>();
  for (const row of options.db.prepare('SELECT item, at, device_id, value FROM settings_sync').all()) rows.set(String(row.item), { id: String(row.item), at: Number(row.at), by: String(row.device_id), value: JSON.parse(String(row.value)) });
  const listeners = new Set<(news: SyncNews) => void>();
  let timer: NodeJS.Timeout | null = null;

  const groupOn = (id: string): boolean => {
    const group = syncGroupOf(id);
    return group !== null && syncOn(settings.current().devices.sync, group);
  };
  const groupsOn = (): string => syncGroups.filter((group) => syncOn(settings.current().devices.sync, group)).join(' ');
  const refused = (id: string): boolean => settings.refused().includes(syncKeyOf(id) ?? '');

  const read = (before: ReadonlyMap<string, unknown>): Map<string, unknown> => {
    const values = syncValues(settings.current());
    if (settings.refused().length === 0) return values;
    for (const id of [...values.keys()]) if (refused(id)) values.delete(id);
    for (const [id, value] of before) if (refused(id)) values.set(id, value);
    return values;
  };

  let seen: ReadonlyMap<string, unknown> = read(new Map());
  let known = seen;
  let empty = settings.picked().length === 0;
  let lastGroups = groupsOn();

  const put = (entry: SyncEntry): void => {
    upsert.run(entry.id, entry.at, entry.by, JSON.stringify(entry.value));
    rows.set(entry.id, entry);
  };

  function record(): void {
    const changed = new Set(syncChanges(known, seen));
    for (const [id, before] of pending) {
      if (changed.has(id)) continue;
      pending.delete(id);
      if (before !== undefined) {
        put(before);
        continue;
      }
      remove.run(id);
      rows.delete(id);
    }
    for (const id of changed) {
      const value = seen.get(id) ?? null;
      const before = pending.has(id) ? pending.get(id) : rows.get(id);
      if (id.length > syncIdLimit || JSON.stringify(value).length > syncValueLimit || (!rows.has(id) && rows.size >= itemLimit)) {
        options.log('settings-sync-skipped', { item: id.split('/')[0] ?? '' });
        continue;
      }
      pending.set(id, before);
      put({ id, at: Math.max(now(), (before?.at ?? 0) + 1), by: options.self(), value });
    }
  }

  function settle(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    known = seen;
    const ids = new Set(pending.keys());
    pending.clear();
    if (ids.size > 0) callEach(listeners, [{ ids, from: null }]);
  }

  const unsubscribe = settings.subscribe((source: SettingsSource) => {
    const wasEmpty = empty;
    empty = settings.picked().length === 0;
    const own = source === 'here' || (source === 'file' && !empty && !wasEmpty);
    if (!own) settle();
    seen = read(seen);
    if (!own) known = seen;
    else {
      record();
      if (timer !== null) clearTimeout(timer);
      timer = pending.size === 0 ? null : setTimeout(settle, options.settleMs ?? settleMs);
    }
    const groups = groupsOn();
    if (groups === lastGroups) return;
    lastGroups = groups;
    callEach(listeners, [{ ids: null, from: null }]);
  });

  return {
    entries: (ids) => [...rows.values()].filter((entry) => (ids === null || ids.has(entry.id)) && !pending.has(entry.id) && groupOn(entry.id)),
    take(from, entries, shares) {
      settle();
      const newest = new Map<string, SyncEntry>();
      for (const entry of entries) if (newer(entry, newest.get(entry.id))) newest.set(entry.id, entry);
      const found = [...newest.values()].filter((entry) => groupOn(entry.id) && !refused(entry.id) && syncAllowed(entry.id, shares) && newer(entry, rows.get(entry.id)) && JSON.stringify(entry.value).length <= syncValueLimit);
      if (found.length === 0) return;
      const { change, taken } = withSynced(settings.current(), found, options.extensionSchema);
      const kept = new Set(taken);
      const fresh = found.filter((entry) => kept.has(entry.id) && !rows.has(entry.id));
      if (rows.size + fresh.length > itemLimit) return options.log('settings-sync-refused', { device: from, reason: 'too many items' });
      if (Object.keys(change).length > 0 && !settings.change(change, 'sync')) return options.log('settings-sync-refused', { device: from, reason: 'settings.json cannot be changed' });
      const ids = new Set<string>();
      for (const entry of found) {
        if (!kept.has(entry.id)) continue;
        put(entry);
        ids.add(entry.id);
      }
      if (ids.size === 0) return;
      options.log('settings-sync-taken', { device: from, count: ids.size });
      callEach(listeners, [{ ids, from }]);
    },
    wants(shares) {
      const groups = groupsOn();
      return groups === '' || !shares.sessions || !shares.settings ? null : `${groups} ${String(shares.control)} ${String(shares.plugins)} ${String(shares.devices)}`;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close() {
      settle();
      unsubscribe();
      listeners.clear();
    },
  };
}
