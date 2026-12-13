import type { DatabaseSync } from 'node:sqlite';
import type { ProjectGroupAction } from '@harness/protocol';
import type { ProjectGroup } from '@harness/protocol/sessions';
import { callEach } from './listeners.ts';
import type { ProjectViews } from './project-views.ts';

export type ProjectGroups = {
  all(): ProjectGroup[];
  run(action: ProjectGroupAction): void;
  subscribe(listener: (groups: ProjectGroup[]) => void): () => void;
};

type Row = { id: string; name: string; folded: number };

export function openProjectGroups(db: DatabaseSync, views: ProjectViews): ProjectGroups {
  const listeners = new Set<(groups: ProjectGroup[]) => void>();
  const list = db.prepare('SELECT id, name, folded FROM project_groups ORDER BY position, name');
  const write = db.prepare('INSERT INTO project_groups (id, name, position) VALUES (?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM project_groups)) ON CONFLICT (id) DO UPDATE SET name = excluded.name');
  const rename = db.prepare('UPDATE project_groups SET name = ? WHERE id = ?');
  const fold = db.prepare('UPDATE project_groups SET folded = ? WHERE id = ?');
  const place = db.prepare('UPDATE project_groups SET position = ? WHERE id = ?');
  const remove = db.prepare('DELETE FROM project_groups WHERE id = ?');
  const all = (): ProjectGroup[] => (list.all() as Row[]).map((row) => ({ id: row.id, name: row.name, folded: row.folded === 1 }));
  const known = (id: string): boolean => all().some((group) => group.id === id);
  return {
    all,
    run(action) {
      if (action.do === 'new') {
        write.run(action.id, action.name);
        if (action.project !== undefined) views.place(action.project, action.id, []);
      } else if (action.do === 'rename') rename.run(action.name, action.id);
      else if (action.do === 'fold') fold.run(action.folded ? 1 : 0, action.id);
      else if (action.do === 'order') action.ids.forEach((id, position) => place.run(position, id));
      else if (action.do === 'delete') {
        views.ungroup(action.id);
        remove.run(action.id);
      } else {
        if (action.group !== null && !known(action.group)) return;
        views.place(action.project, action.group, action.order);
        return;
      }
      callEach(listeners, [all()]);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
