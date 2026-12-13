import type { ProjectGroupAction } from '@harness/protocol';
import type { ProjectGroup, ProjectView } from '@harness/protocol/sessions';
import type { MenuItem } from './sessionMenu.ts';
import { stepOrder } from './sidebarView.ts';

type Run = (action: ProjectGroupAction) => void;

export const newGroupName = 'New group';

export const newGroupId = (): string => crypto.randomUUID();

export function groupMembers(views: Readonly<Record<string, ProjectView>>, group: string, known: ReadonlySet<string>): string[] {
  return Object.entries(views)
    .filter(([path, view]) => view.group === group && known.has(path))
    .sort(([a, left], [b, right]) => (left.position ?? Infinity) - (right.position ?? Infinity) || (a < b ? -1 : a > b ? 1 : 0))
    .map(([path]) => path);
}

export function projectGroupItems(project: string, groups: readonly ProjectGroup[], views: Readonly<Record<string, ProjectView>>, known: ReadonlySet<string>, run: Run, startNew: (project: string) => void): MenuItem[] {
  const current = groups.find((group) => group.id === views[project]?.group);
  const members = current === undefined ? [] : groupMembers(views, current.id, known);
  const at = members.indexOf(project);
  const step = (by: -1 | 1) => (current === undefined ? null : (run({ do: 'place', project, group: current.id, order: stepOrder(members, project, by) }), null));
  return [
    {
      id: 'move-to-group',
      label: 'Move to group',
      run: () => null,
      items: [
        ...groups.map((group) => ({ id: `group-${group.id}`, label: group.name, checked: group.id === current?.id, run: () => (run({ do: 'place', project, group: group.id, order: [] }), null) })),
        { id: 'new-group', label: 'New group...', run: () => (startNew(project), null) },
      ],
    },
    ...(current === undefined
      ? []
      : [
          { id: 'remove-from-group', label: 'Remove from group', run: () => (run({ do: 'place', project, group: null, order: [] }), null) },
          { id: 'project-up', label: 'Move up', ...(at <= 0 ? { off: 'The Project is first in its group' } : {}), run: () => step(-1) },
          { id: 'project-down', label: 'Move down', ...(at === -1 || at === members.length - 1 ? { off: 'The Project is last in its group' } : {}), run: () => step(1) },
        ]),
  ];
}

export function groupMenuGroups(id: string, groups: readonly ProjectGroup[], run: Run, rename: (id: string) => void): MenuItem[][] {
  const ids = groups.map((group) => group.id);
  const at = ids.indexOf(id);
  return [
    [
      { id: 'rename-group', label: 'Rename', run: () => (rename(id), null) },
      { id: 'group-up', label: 'Move up', ...(at <= 0 ? { off: 'The group is first' } : {}), run: () => (run({ do: 'order', ids: stepOrder(ids, id, -1) }), null) },
      { id: 'group-down', label: 'Move down', ...(at === -1 || at === ids.length - 1 ? { off: 'The group is last' } : {}), run: () => (run({ do: 'order', ids: stepOrder(ids, id, 1) }), null) },
    ],
    [{ id: 'delete-group', label: 'Delete group', run: () => (run({ do: 'delete', id }), null) }],
  ];
}
