import type { DatabaseSync } from 'node:sqlite';
import { noProjectSettings, type ProjectSettings } from '@harness/protocol/launch';
import { keyOf } from './trust.ts';

export type ProjectSettingsStore = {
  get(project: string): ProjectSettings;
  set(project: string, settings: ProjectSettings): ProjectSettings;
};

const textOf = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

export function openProjectSettings(db: DatabaseSync): ProjectSettingsStore {
  const select = db.prepare('SELECT start_command, start_on_resume, default_model, default_effort, default_permission_mode FROM project_settings WHERE project = ?');
  const upsert = db.prepare(
    'INSERT INTO project_settings (project, start_command, start_on_resume, default_model, default_effort, default_permission_mode) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (project) DO UPDATE SET start_command = excluded.start_command, start_on_resume = excluded.start_on_resume, default_model = excluded.default_model, default_effort = excluded.default_effort, default_permission_mode = excluded.default_permission_mode',
  );
  return {
    get(project) {
      const row = select.get(keyOf(project));
      if (row === undefined) return noProjectSettings;
      return { startCommand: textOf(row.start_command), startOnResume: row.start_on_resume === 1, defaultModel: textOf(row.default_model), defaultEffort: textOf(row.default_effort), defaultPermissionMode: textOf(row.default_permission_mode) };
    },
    set(project, settings) {
      const command = settings.startCommand?.trim() ?? '';
      const clean = { ...settings, startCommand: command === '' ? null : command };
      upsert.run(keyOf(project), clean.startCommand, clean.startOnResume ? 1 : 0, clean.defaultModel, clean.defaultEffort, clean.defaultPermissionMode);
      return clean;
    },
  };
}
