import type { MenuItem } from '../sessionMenu.ts';
import { olderText, type RowDevice } from './sidebar.ts';

export type PeerRule = 'here' | 'sessions' | 'control' | 'mute' | 'new' | 'start' | 'terminal' | 'admin' | 'read' | 'itself';

const rules: Readonly<Record<string, PeerRule>> = {
  'open-new-tab': 'sessions',
  rename: 'control',
  pin: 'control',
  'mark-read': 'sessions',
  'mark-completed': 'sessions',
  'stop-turn': 'control',
  'keep-going': 'control',
  'admin-mode': 'admin',
  'keep-warm': 'control',
  fork: 'new',
  'fork-worktree': 'new',
  'git.open-session': 'sessions',
  'fork-tree.show-in-fork-tree': 'sessions',
  'show-in-explorer': 'itself',
  'open-in-app': 'itself',
  'move-to-terminal': 'new',
  'copy-id': 'here',
  'copy-resume': 'here',
  'copy-path': 'here',
  'export-import.export': 'read',
  'run-start': 'start',
  info: 'sessions',
  mute: 'mute',
  unimportant: 'control',
  archive: 'control',
  'move-to-project': 'new',
  delete: 'control',
  'new-session-here': 'control',
  'new-terminal-tab': 'terminal',
  'open-in-git': 'sessions',
  'show-project-in-explorer': 'itself',
  'copy-project-path': 'here',
  'project-settings': 'control',
};

export const peerRule = (id: string): PeerRule | undefined => (Object.hasOwn(rules, id) ? rules[id] : undefined);

export const itselfText = (name: string): string => `Only on ${name} itself`;

export function peerOff(device: RowDevice, rule: PeerRule | undefined): string | null {
  if (rule === 'here') return null;
  if (!device.online) return `${device.name} is offline`;
  if (rule === undefined || rule === 'itself') return itselfText(device.name);
  if (rule === 'admin') return device.admin === true ? null : device.terminals === false ? `${device.name} does not share Terminal with this PC` : olderText(device.name);
  if (rule !== 'sessions' && rule !== 'read' && device.controls === false) return `${device.name} does not share Control with this PC`;
  if ((rule === 'start' || rule === 'terminal') && device.terminals === false) return `${device.name} does not share Terminal with this PC`;
  return ((rule === 'new' || rule === 'terminal' || rule === 'read') && device.older === true) || (rule === 'mute' && device.mutes === false) ? olderText(device.name) : null;
}

const holders: ReadonlySet<string> = new Set(['fork-menu', 'open-in', 'copy-menu', 'modes']);

export function peerItems(items: readonly MenuItem[], device: RowDevice): MenuItem[] {
  return items.map((item) => {
    if (holders.has(item.id) && item.items !== undefined) {
      const inner = peerItems(item.items, device);
      const why = inner[0]?.off;
      return { ...item, items: inner, ...(why !== undefined && inner.every((other) => other.off === why) ? { off: why } : {}) };
    }
    const off = peerOff(device, peerRule(item.id)) ?? item.off;
    const { off: _off, ...rest } = item;
    return off === undefined ? rest : { ...rest, off };
  });
}
