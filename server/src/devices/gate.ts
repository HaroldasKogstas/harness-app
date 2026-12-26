import type { ClientMessage, ServerMessage } from '@harness/protocol';
import { AgentSearchRun, idleAgentSearch } from '@harness/protocol/agent-search';
import { shareClasses, shareNames, type DevicesView, type RemoteWindowView, type ShareSet } from '@harness/protocol/devices';
import { noMoves } from '@harness/protocol/network-paths';
import { allows, mayGiveAdmin, sendsTo, type Access } from '@harness/protocol/remote-access';
import type { AdminView } from '@harness/protocol/sessions';
import { defaultSettings, pageSettings } from '@harness/protocol/settings';
import { emptyTerminals } from '@harness/protocol/terminals';
import type { PingSocket } from './presence.ts';

export type RemoteSocket = { windowId: string; via: string | null; view(): RemoteWindowView; shares(): ShareSet; homeName(): string; track(socket: PingSocket & { close(code?: number, reason?: string): void }): () => void };

const tabOwner = (owner: string): string | null => (owner.startsWith('tab:') ? owner.slice('tab:'.length) : null);

const tabKinds: ReadonlySet<string> = new Set(['send-prompt', 'send-now', 'ask-answer', 'tab-close', 'tab-close-others', 'tab-activate', 'tab-move', 'tab-place', 'tab-lock', 'tab-page-state', 'terminal-run', 'terminal-tab', 'history', 'admin-mode']);

const ownerKinds: ReadonlySet<string> = new Set(['save-draft', 'draft-load', 'stash', 'stash-load', 'attach-data']);

export function tabNamed(message: ClientMessage): string | null {
  if (tabKinds.has(message.type) && 'tab' in message && typeof message.tab === 'string') return message.tab;
  if (ownerKinds.has(message.type) && 'owner' in message && typeof message.owner === 'string') return tabOwner(message.owner);
  if (message.type === 'open-session' && message.draftFrom !== undefined) return tabOwner(message.draftFrom);
  return null;
}

const noShares = Object.fromEntries(shareClasses.map((share) => [share, false])) as ShareSet;

export const smallView = (view: DevicesView, sees: (device: string) => boolean): DevicesView => ({
  small: true,
  self: { ...view.self, origin: null },
  devices: view.devices
    .filter((device) => device.kind === 'pc' && device.state === 'trusted' && sees(device.deviceId))
    .map(({ deviceId, name, icon, color, kind, online, shares: { stats } }) => ({ deviceId, name, icon, color, kind, online, origin: null, state: 'trusted', lastSeen: null, version: null, addedAt: 0, addedBy: null, shares: { ...noShares, stats }, custom: {}, sessions: 0, trustsThis: true })),
  link: { enabled: true, state: 'on', error: null, origin: null },
  offer: null,
  tailnet: { installed: false, running: false, https: false, self: null, peers: [], problem: null },
});

const adminSeen = (views: { [id: string]: AdminView }, view: RemoteWindowView, ownTab: (tabId: string) => boolean): { [id: string]: AdminView } => {
  if (!mayGiveAdmin(view) && !(view.via === null && view.phone === true)) return {};
  return Object.fromEntries(Object.entries(views).filter(([id]) => tabOwner(id) === null || ownTab(tabOwner(id) ?? '')));
};

export function outgoing(message: ServerMessage, remote: Pick<RemoteSocket, 'view' | 'shares'>, ownTab: (tabId: string) => boolean, sees: (device: string) => boolean): ServerMessage | null {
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
      adminMode: adminSeen(message.adminMode ?? {}, remote.view(), ownTab),
      projectJoins: (message.projectJoins ?? []).filter((join) => on('devices') || sees(join.device)),
      asks: Object.fromEntries(Object.entries(message.asks).filter(([tabId]) => ownTab(tabId))),
      builds: { builds: [], last: null, running: null },
      windows: [],
      presets: [],
      riderFound: null,
      remote: { ...remote.view(), now: Date.now() },
    };
  }
  if (!sendsTo(message, shares)) return null;
  if (message.type === 'admin-mode') return { ...message, sessions: adminSeen(message.sessions, remote.view(), ownTab) };
  if (message.type === 'ask' && !ownTab(message.tab)) return null;
  if ((message.type === 'draft' || message.type === 'stash') && tabOwner(message.owner) !== null && !ownTab(tabOwner(message.owner) ?? '')) return null;
  if (message.type === 'notice' && tabOwner(message.sessionId) !== null && !ownTab(tabOwner(message.sessionId) ?? '')) return null;
  if (message.type === 'devices') return on('devices') ? { ...message, offer: null } : { type: 'devices', ...smallView(message, sees) };
  if (message.type === 'networks') return { ...message, pcs: message.pcs.filter((pc) => sees(pc.device)) };
  if (message.type === 'project-joins' && !on('devices')) return { ...message, joins: message.joins.filter((join) => sees(join.device)) };
  return message;
}

export function agentHitsFor(value: unknown, sees: (device: string) => boolean): unknown {
  const run = AgentSearchRun.safeParse(value);
  return run.success ? { ...run.data, results: run.data.results.filter((hit) => hit.device === undefined || sees(hit.device)) } : idleAgentSearch;
}

export function refusal(message: ClientMessage, access: Access, homeName: string, given?: string): ServerMessage[] {
  const share = access === 'window' ? 'sessions' : access;
  const text = given ?? (share === 'never' ? `This needs the Harness window on ${homeName}.` : `${homeName} does not share ${shareNames[share]} with this Device.`);
  const id = 'id' in message && typeof message.id === 'number' ? { id: message.id } : {};
  const answers: ServerMessage[] = [{ type: 'remote-refused', kind: message.type, share, text, ...id }];
  if (message.type === 'ext-call') answers.push({ type: 'ext-result', call: message.call, error: text });
  if (message.type === 'agent-call') answers.push({ type: 'agent-call-result', id: message.id, text, error: true });
  if (message.type === 'ext-watch') answers.push({ type: 'ext-data', watch: message.watch, error: text });
  if (message.type === 'attach-path' || message.type === 'attach-data') answers.push({ type: 'attached', id: message.id, part: null, error: text });
  if (message.type === 'path-kind') answers.push({ type: 'path-kind', id: message.id, folder: false });
  if (message.type === 'path-moves') answers.push({ type: 'path-moves', id: message.id, ...noMoves });
  return answers;
}
