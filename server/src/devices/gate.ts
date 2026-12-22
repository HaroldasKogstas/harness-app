import type { ClientMessage, ServerMessage } from '@harness/protocol';
import { shareNames, type RemoteWindowView, type ShareSet } from '@harness/protocol/devices';
import { allows, sendsTo, type Access } from '@harness/protocol/remote-access';
import { defaultSettings, pageSettings } from '@harness/protocol/settings';
import { emptyTerminals } from '@harness/protocol/terminals';
import type { PingSocket } from './presence.ts';

export type RemoteSocket = { windowId: string; via: string | null; view(): RemoteWindowView; shares(): ShareSet; homeName(): string; track(socket: PingSocket & { close(code?: number, reason?: string): void }): () => void };

const tabOwner = (owner: string): string | null => (owner.startsWith('tab:') ? owner.slice('tab:'.length) : null);

const tabKinds: ReadonlySet<string> = new Set(['send-prompt', 'send-now', 'ask-answer', 'tab-close', 'tab-close-others', 'tab-activate', 'tab-move', 'tab-place', 'tab-lock', 'tab-page-state', 'terminal-run', 'terminal-tab', 'history']);

const ownerKinds: ReadonlySet<string> = new Set(['save-draft', 'draft-load', 'stash', 'stash-load', 'attach-data']);

export function tabNamed(message: ClientMessage): string | null {
  if (tabKinds.has(message.type) && 'tab' in message && typeof message.tab === 'string') return message.tab;
  if (ownerKinds.has(message.type) && 'owner' in message && typeof message.owner === 'string') return tabOwner(message.owner);
  if (message.type === 'open-session' && message.draftFrom !== undefined) return tabOwner(message.draftFrom);
  return null;
}

export function outgoing(message: ServerMessage, remote: Pick<RemoteSocket, 'view' | 'shares'>, ownTab: (tabId: string) => boolean): ServerMessage | null {
  const shares = remote.shares();
  const on = (access: Access) => allows(access, shares);
  if (message.type === 'snapshot') {
    return {
      ...message,
      shells: on('terminal') ? message.shells : {},
      terminals: on('terminal') ? message.terminals : emptyTerminals,
      limits: on('stats') ? message.limits : [],
      commands: on('plugins') ? message.commands : [],
      folderCommands: on('plugins') ? message.folderCommands : {},
      settings: on('settings') ? message.settings : pageSettings(defaultSettings),
      settingsPicked: on('settings') ? message.settingsPicked : [],
      settingsNotice: on('settings') ? message.settingsNotice : null,
      engineFacts: on('settings') ? message.engineFacts : null,
      remoteControl: on('control') ? message.remoteControl : {},
      adminMode: {},
      projectJoins: on('devices') ? (message.projectJoins ?? []) : [],
      asks: Object.fromEntries(Object.entries(message.asks).filter(([tabId]) => ownTab(tabId))),
      builds: { builds: [], last: null, running: null },
      windows: [],
      presets: [],
      riderFound: null,
      remote: remote.view(),
    };
  }
  if (!sendsTo(message, shares)) return null;
  if (message.type === 'ask' && !ownTab(message.tab)) return null;
  if ((message.type === 'draft' || message.type === 'stash') && tabOwner(message.owner) !== null && !ownTab(tabOwner(message.owner) ?? '')) return null;
  if (message.type === 'devices') return { ...message, offer: null };
  return message;
}

export function refusal(message: ClientMessage, access: Access, homeName: string, given?: string): ServerMessage[] {
  const share = access === 'window' ? 'sessions' : access;
  const text = given ?? (share === 'never' ? `This needs the Harness window on ${homeName}.` : `${homeName} does not share ${shareNames[share]} with this Device.`);
  const id = 'id' in message && typeof message.id === 'number' ? { id: message.id } : {};
  const answers: ServerMessage[] = [{ type: 'remote-refused', kind: message.type, share, text, ...id }];
  if (message.type === 'ext-call') answers.push({ type: 'ext-result', call: message.call, error: text });
  if (message.type === 'ext-watch') answers.push({ type: 'ext-data', watch: message.watch, error: text });
  if (message.type === 'attach-path' || message.type === 'attach-data') answers.push({ type: 'attached', id: message.id, part: null, error: text });
  if (message.type === 'path-kind') answers.push({ type: 'path-kind', id: message.id, folder: false });
  return answers;
}
