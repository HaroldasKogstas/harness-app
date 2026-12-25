import { Icon, type IconName } from '../icons.tsx';
import type { ShownItem } from '../SessionMenu.tsx';

const icons: Readonly<Record<string, IconName>> = {
  'session-panel': 'sidebar',
  terminal: 'term',
  'open-new-tab': 'tab',
  rename: 'edit',
  pin: 'pin',
  'mark-read': 'mailOpen',
  'mark-completed': 'check',
  'stop-turn': 'stop',
  modes: 'sliders',
  'fork-menu': 'branch',
  'open-in': 'external',
  'copy-menu': 'copy',
  export: 'update',
  'run-start': 'play',
  info: 'info',
  mute: 'bellOff',
  unimportant: 'minus',
  archive: 'archive',
  'move-to-project': 'folder',
  delete: 'trash',
  'end-incognito': 'x',
  'new-session-on': 'plus',
  'open-device': 'external',
  'new-session-here': 'plus',
  'new-terminal-tab': 'term',
  'move-to-group': 'folder',
  'merge-back': 'layers',
  'merge-with': 'layers',
  'split-by-device': 'sidebar',
  'open-in-git': 'branch',
  'show-project-in-explorer': 'external',
  'copy-project-path': 'copy',
  'project-settings': 'gear',
  'fold-all-projects': 'compact',
  'rename-group': 'edit',
  'group-up': 'arrowUp',
  'group-down': 'arrowDown',
  'delete-group': 'trash',
  attach: 'plus',
  editor: 'edit',
  explorer: 'external',
  copy: 'copy',
  'copy-image': 'copy',
  'save-image': 'update',
  open: 'external',
  'tab-close': 'x',
  'tab-close-others': 'tab',
  'tab-reopen': 'rewind',
  'tab-lock': 'lock',
  'tab-view': 'layers',
  'session-more': 'dots',
};

const iconOf = (item: ShownItem): IconName | undefined => item.id.split('.').flatMap((part) => icons[part] ?? [])[0];

const isBare = (item: ShownItem): boolean => item.heading !== true && item.icon === undefined && item.icons === undefined && item.row === undefined;

export function withIcons(groups: ReadonlyArray<readonly ShownItem[]>): ReadonlyArray<readonly ShownItem[]> {
  if (groups.flat().some((item) => isBare(item) && iconOf(item) === undefined)) return groups;
  return groups.map((group) =>
    group.map((item) => {
      const name = iconOf(item);
      return isBare(item) && name !== undefined ? { ...item, icon: <Icon name={name} /> } : item;
    }),
  );
}
