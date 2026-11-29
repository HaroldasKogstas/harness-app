import type { DatabaseSync } from 'node:sqlite';
import type { ProjectView } from '@harness/protocol/sessions';
import { callEach } from './listeners.ts';

export type ProjectViews = {
  all(): Record<string, ProjectView>;
  change(project: string, change: Partial<Omit<ProjectView, 'position'>>): void;
  order(projects: readonly string[]): void;
  subscribe(listener: (views: Record<string, ProjectView>) => void): () => void;
};

type Row = { project: string; collapsed: number; more: number; position: number | null; fold: number; opened: number };

export function openProjectViews(db: DatabaseSync): ProjectViews {
  const rows = db.prepare('SELECT project, collapsed, more, position, fold, opened FROM project_views').all() as Row[];
  const views: Record<string, ProjectView> = Object.fromEntries(
    rows.map((row) => [row.project, { collapsed: row.collapsed === 1, more: row.more === 1, ...(row.position === null ? {} : { position: row.position }), ...(row.fold === 1 ? { fold: true } : {}), ...(row.opened === 1 ? { opened: true } : {}) }]),
  );
  const listeners = new Set<(views: Record<string, ProjectView>) => void>();
  const upsert = db.prepare(
    'INSERT INTO project_views (project, collapsed, more, fold, opened) VALUES (?, ?, ?, ?, ?) ON CONFLICT (project) DO UPDATE SET collapsed = excluded.collapsed, more = excluded.more, fold = excluded.fold, opened = excluded.opened',
  );
  const place = db.prepare('INSERT INTO project_views (project, position) VALUES (?, ?) ON CONFLICT (project) DO UPDATE SET position = excluded.position');
  return {
    all: () => ({ ...views }),
    order(projects) {
      projects.forEach((project, position) => {
        views[project] = { collapsed: false, more: false, ...views[project], position };
        place.run(project, position);
      });
      callEach(listeners, [{ ...views }]);
    },
    change(project, change) {
      const view = { collapsed: false, more: false, ...views[project], ...change };
      views[project] = view;
      upsert.run(project, view.collapsed ? 1 : 0, view.more ? 1 : 0, view.fold === true ? 1 : 0, view.opened === true ? 1 : 0);
      callEach(listeners, [{ ...views }]);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
