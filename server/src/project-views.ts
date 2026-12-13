import type { DatabaseSync } from 'node:sqlite';
import type { ProjectView } from '@harness/protocol/sessions';
import { callEach } from './listeners.ts';

export type ProjectViews = {
  all(): Record<string, ProjectView>;
  change(project: string, change: Partial<Omit<ProjectView, 'position'>>): void;
  order(projects: readonly string[]): void;
  place(project: string, group: string | null, order: readonly string[]): void;
  ungroup(group: string): void;
  subscribe(listener: (views: Record<string, ProjectView>) => void): () => void;
};

type Row = { project: string; collapsed: number; more: number; position: number | null; fold: number; opened: number; group_id: string | null };

export function openProjectViews(db: DatabaseSync): ProjectViews {
  const rows = db.prepare('SELECT project, collapsed, more, position, fold, opened, group_id FROM project_views').all() as Row[];
  const views: Record<string, ProjectView> = Object.fromEntries(
    rows.map((row) => [row.project, { collapsed: row.collapsed === 1, more: row.more === 1, ...(row.position === null ? {} : { position: row.position }), ...(row.fold === 1 ? { fold: true } : {}), ...(row.opened === 1 ? { opened: true } : {}), ...(row.group_id === null ? {} : { group: row.group_id }) }]),
  );
  const listeners = new Set<(views: Record<string, ProjectView>) => void>();
  const upsert = db.prepare(
    'INSERT INTO project_views (project, collapsed, more, fold, opened) VALUES (?, ?, ?, ?, ?) ON CONFLICT (project) DO UPDATE SET collapsed = excluded.collapsed, more = excluded.more, fold = excluded.fold, opened = excluded.opened',
  );
  const place = db.prepare('INSERT INTO project_views (project, position) VALUES (?, ?) ON CONFLICT (project) DO UPDATE SET position = excluded.position');
  const join = db.prepare('INSERT INTO project_views (project, group_id) VALUES (?, ?) ON CONFLICT (project) DO UPDATE SET group_id = excluded.group_id');
  const positionOf = (project: string, position: number | null): void => {
    const { position: _old, ...view } = { collapsed: false, more: false, ...views[project] };
    views[project] = position === null ? view : { ...view, position };
    place.run(project, position);
  };
  const groupOf = (project: string, group: string | null): void => {
    const { group: _old, ...view } = { collapsed: false, more: false, ...views[project] };
    views[project] = group === null ? view : { ...view, group };
    join.run(project, group);
  };
  const changed = (): void => callEach(listeners, [{ ...views }]);
  return {
    all: () => ({ ...views }),
    order(projects) {
      projects.forEach((project, position) => positionOf(project, position));
      changed();
    },
    place(project, group, order) {
      const before = views[project]?.group ?? null;
      groupOf(project, group);
      if (order.length > 0) order.forEach((item, position) => positionOf(item, position));
      else if (group === null) positionOf(project, null);
      else if (before !== group) positionOf(project, Math.max(-1, ...Object.entries(views).flatMap(([path, view]) => (path !== project && view.group === group && view.position !== undefined ? [view.position] : []))) + 1);
      changed();
    },
    ungroup(group) {
      for (const [project, view] of Object.entries(views)) if (view.group === group) groupOf(project, null);
      changed();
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
