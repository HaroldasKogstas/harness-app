import type { DatabaseSync } from 'node:sqlite';
import type { EngineDefaults } from '@harness/protocol/launch';
import { keyOf } from './trust.ts';

export type LastUsedStore = {
  get(project: string | null): EngineDefaults | null;
  record(project: string, used: Partial<Omit<EngineDefaults, 'claudeEfforts'>>, at?: number): void;
};

const globalScope = '';

const textOf = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

export function openLastUsed(db: DatabaseSync, now: () => number = Date.now): LastUsedStore {
  const select = db.prepare('SELECT model, effort, permission_mode FROM last_used_options WHERE scope = ?');
  const upsert = db.prepare(
    'INSERT INTO last_used_options (scope, model, effort, permission_mode, saved_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (scope) DO UPDATE SET model = excluded.model, effort = excluded.effort, permission_mode = excluded.permission_mode, saved_at = excluded.saved_at WHERE excluded.saved_at >= last_used_options.saved_at',
  );
  return {
    get(project) {
      const row = select.get(project === null ? globalScope : keyOf(project));
      return row === undefined ? null : { model: textOf(row.model), effort: textOf(row.effort), permissionMode: textOf(row.permission_mode) };
    },
    record(project, used, at = now()) {
      for (const scope of [globalScope, keyOf(project)]) {
        const row = select.get(scope);
        const kept = { model: textOf(row?.model), effort: textOf(row?.effort), permissionMode: textOf(row?.permission_mode), ...used };
        upsert.run(scope, kept.model ?? null, kept.effort ?? null, kept.permissionMode ?? null, at);
      }
    },
  };
}
