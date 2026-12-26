import type { ClientMessage, ServerMessage } from '@harness/protocol';
import type { RemoteWindowView } from '@harness/protocol/devices';
import { closedFileText, filesText } from '@harness/protocol/devices';
import { accessOf, allows, extensionAccess, mayGiveAdmin, remoteAccess, settingAccess } from '@harness/protocol/remote-access';
import type { PageKey } from '@harness/protocol/settings';
import { remote } from '../bridge.ts';
import { hostOpensFiles } from '../compact/frameBar.ts';
import type { MenuItem } from '../sessionMenu.ts';
import { hearsClock } from './pageClock.ts';

let view: RemoteWindowView | null = null;

export const homeName = (): string | null => view?.device.name ?? null;

const shownRefusals = new Set<string>();

const refusedTexts = new Set<string>();

const shownInPlace: ReadonlySet<string> = new Set(['ext-watch', 'ext-call', 'path-kind']);

export function receiveRemote(message: ServerMessage, notice: (text: string) => void): void {
  if (message.type === 'snapshot') {
    view = message.remote ?? null;
    hearsClock(view?.now);
    shownRefusals.clear();
  }
  if (message.type !== 'remote-refused') return;
  refusedTexts.add(message.text);
  if (shownInPlace.has(message.kind) || shownRefusals.has(message.text)) return;
  shownRefusals.add(message.text);
  notice(message.text);
}

export const isRefusal = (error: Error): boolean => remote !== null && refusedTexts.has(error.message);

export function showsKind(type: ClientMessage['type']): boolean {
  if (remote === null) return true;
  if (type === 'admin-mode') return view !== null && mayGiveAdmin(view);
  const access = remoteAccess[type];
  return view === null ? access !== 'never' : allows(access, view.shares);
}

export const opensHere = (): boolean => showsKind('path-action') || hostOpensFiles.get();

export function useOpensHere(): boolean {
  const inHost = hostOpensFiles.use();
  return showsKind('path-action') || inHost;
}

export const noFileText = (): string => (view?.shares.control === true ? closedFileText : filesText)(homeName() ?? 'The other PC');

export function maySet(key: PageKey): boolean {
  if (remote === null) return true;
  const access = settingAccess[key] ?? remoteAccess['settings-change'];
  return view === null ? access !== 'never' : allows(access, view.shares);
}

export function mayRun(message: ClientMessage): boolean {
  if (remote === null) return true;
  const access = accessOf(message);
  return view === null ? access !== 'never' : allows(access, view.shares);
}

export function showsExtension(name: string): boolean {
  if (remote === null || view === null) return true;
  return allows(Object.hasOwn(extensionAccess, name) ? (extensionAccess[name]?.watch ?? 'control') : 'control', view.shares);
}

export const showsAction = (extension: string, action: string): boolean => mayRun({ type: 'ext-call', call: 0, extension, action, input: null });

const itemKinds: Readonly<Record<string, ClientMessage['type']>> = {
  'show-in-explorer': 'session-action',
  'open-in-app': 'session-action',
  'show-project-in-explorer': 'path-action',
  'path.editor': 'path-action',
  'path.explorer': 'path-action',
  'file.open': 'path-action',
  'file.editor': 'path-action',
  'file.explorer': 'path-action',
  'tab-window': 'tab-window',
  'window-save': 'preset-save',
  'move-to-terminal': 'fallback-move',
  'admin-mode': 'admin-mode',
  'merge-back': 'project-join',
  'merge-with': 'project-join',
  'split-by-device': 'project-join',
  'run-start': 'start-command-run',
  'new-terminal-tab': 'terminal-tab',
  delete: 'delete-run',
};

export function shownItems(groups: MenuItem[][]): MenuItem[][] {
  if (remote === null) return groups;
  const keep = (items: MenuItem[]): MenuItem[] =>
    items.flatMap((item) => {
      const kind = itemKinds[item.id];
      if (kind !== undefined && !(kind === 'path-action' ? opensHere() : showsKind(kind))) return [];
      if (item.groups !== undefined) {
        const inner = item.groups.map(keep).filter((group) => group.length > 0);
        return inner.length === 0 ? [] : [{ ...item, groups: inner }];
      }
      if (item.items === undefined) return [item];
      const inner = keep(item.items);
      return inner.length === 0 ? [] : [{ ...item, items: inner }];
    });
  return groups.map(keep).filter((group) => group.length > 0);
}
