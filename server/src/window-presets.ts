import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { appIconOf, type AppIcon } from '@harness/protocol/app-icons';
import { gitPreset, PresetState, type WindowPreset } from '@harness/protocol/tabs';
import { callEach } from './listeners.ts';

export type WindowPresets = {
  list(): WindowPreset[];
  get(id: string): WindowPreset | undefined;
  save(name: string, state: PresetState, replace?: string, icon?: AppIcon): WindowPreset;
  rename(id: string, name: string): void;
  setIcon(id: string, icon: AppIcon): void;
  remove(id: string): void;
  subscribe(listener: (presets: WindowPreset[]) => void): () => void;
};

type Row = { id: string; name: string; state: string; icon: string | null };

export function hideGitStatusOnce(db: DatabaseSync): void {
  const row = db.prepare('SELECT state FROM window_presets WHERE id = ? AND icon IS NULL').get(gitPreset.id) as { state: string } | undefined;
  if (row === undefined) return;
  try {
    const state = JSON.parse(row.state) as { panels?: Record<string, unknown> } | null;
    if (state?.panels !== undefined && !('statusHidden' in state.panels)) db.prepare('UPDATE window_presets SET state = ? WHERE id = ?').run(JSON.stringify({ ...state, panels: { ...state.panels, statusHidden: true } }), gitPreset.id);
  } catch {}
  db.prepare('UPDATE tab_windows SET status_hidden = 1 WHERE preset = ? AND status_hidden IS NULL').run(gitPreset.id);
  db.prepare('UPDATE window_presets SET icon = ? WHERE id = ?').run(gitPreset.icon, gitPreset.id);
}

export function openWindowPresets(db: DatabaseSync, now: () => number = Date.now): WindowPresets {
  const select = db.prepare('SELECT id, name, state, icon FROM window_presets WHERE deleted_at IS NULL ORDER BY position, id');
  const known = db.prepare('SELECT id FROM window_presets WHERE id = ?');
  const upsert = db.prepare('INSERT INTO window_presets (id, name, state, position, icon) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, state = excluded.state, icon = excluded.icon, deleted_at = NULL');
  const iconRow = db.prepare('UPDATE window_presets SET icon = ? WHERE id = ? AND deleted_at IS NULL');
  const renameRow = db.prepare('UPDATE window_presets SET name = ? WHERE id = ? AND deleted_at IS NULL');
  const deleteRow = db.prepare('UPDATE window_presets SET deleted_at = ? WHERE id = ?');
  const last = db.prepare('SELECT MAX(position) AS position FROM window_presets');
  const listeners = new Set<(presets: WindowPreset[]) => void>();
  if (known.get(gitPreset.id) === undefined) upsert.run(gitPreset.id, gitPreset.name, JSON.stringify(gitPreset.state), 0, gitPreset.icon);
  else hideGitStatusOnce(db);

  const list = (): WindowPreset[] =>
    (select.all() as Row[]).flatMap((row) => {
      try {
        return [{ id: row.id, name: row.name, state: PresetState.parse(JSON.parse(row.state)), icon: appIconOf(row.icon) ?? (row.id === gitPreset.id ? gitPreset.icon : 'harness') }];
      } catch {
        return [];
      }
    });
  const changed = (): void => callEach(listeners, [list()]);

  return {
    list,
    get: (id) => list().find((preset) => preset.id === id),
    save(name, state, replace, icon = 'harness') {
      const id = replace !== undefined && list().some((preset) => preset.id === replace) ? replace : randomBytes(4).toString('hex');
      upsert.run(id, name, JSON.stringify(state), Number((last.get() as { position: number | null }).position ?? 0) + 1, icon);
      changed();
      return { id, name, state, icon };
    },
    setIcon(id, icon) {
      iconRow.run(icon, id);
      changed();
    },
    rename(id, name) {
      renameRow.run(name, id);
      changed();
    },
    remove(id) {
      deleteRow.run(now(), id);
      changed();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
