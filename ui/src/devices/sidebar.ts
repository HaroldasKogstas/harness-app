import { origins, type ListedSession, type Origin, type SessionState } from '@harness/protocol/sessions';
import { compareTextLoose } from '@harness/protocol/list-sort';
import type { DevicesState } from './state.ts';
import type { PeerSession } from '@harness/protocol/devices';

export type RowDevice = { id: string; name: string; icon: string; color: string; kind: string; online: boolean; self: boolean };

export type SidebarDevices = { self: RowDevice; others: readonly RowDevice[]; of(sessionId: string): RowDevice | null };

const peerPrefix = 'peer:';

export const peerKey = (device: string, sessionId: string): string => `${peerPrefix}${device}:${sessionId}`;

export function parsePeerKey(key: string): { device: string; sessionId: string } | null {
  if (!key.startsWith(peerPrefix)) return null;
  const rest = key.slice(peerPrefix.length);
  const at = rest.indexOf(':');
  return at <= 0 ? null : { device: rest.slice(0, at), sessionId: rest.slice(at + 1) };
}

const originOf = (origin: string): Origin => ((origins as readonly string[]).includes(origin) ? (origin as Origin) : 'cli');

export function peerListed(device: RowDevice, session: PeerSession): ListedSession {
  return {
    sessionId: peerKey(device.id, session.sessionId),
    file: '',
    name: session.name,
    project: { path: session.project.path, name: session.project.name, folderGone: false },
    folder: session.folder,
    worktree: null,
    origin: originOf(session.origin),
    device: device.name,
    created: session.created,
    lastActivity: session.lastActivity,
    length: session.length,
    link: null,
  };
}

export type PeerPart = { sessions: ListedSession[]; states: Readonly<Record<string, SessionState>>; devices: SidebarDevices | undefined };

export function peerPart(devices: DevicesState, scope: 'all' | 'this'): PeerPart {
  const view = devices.view;
  if (view === null) return { sessions: [], states: {}, devices: undefined };
  const self: RowDevice = { id: view.self.deviceId, name: view.self.name, icon: view.self.icon, color: view.self.color, kind: view.self.kind, online: true, self: true };
  const others = view.devices
    .filter((device) => device.state === 'trusted' && device.kind === 'pc')
    .map((device): RowDevice => ({ id: device.deviceId, name: device.name, icon: device.icon, color: device.color, kind: device.kind, online: devices.peers[device.deviceId]?.online ?? device.online, self: false }))
    .sort((a, b) => compareTextLoose(a.name, b.name) || (a.id < b.id ? -1 : 1));
  const byKey = new Map<string, RowDevice>();
  const sessions: ListedSession[] = [];
  const states: Record<string, SessionState> = {};
  const remote = devices.remote;
  if (scope === 'all' && (remote === null || remote.via === null))
    for (const device of others) {
      const peer = devices.peers[device.id];
      if (peer === undefined || device.id === remote?.viewer) continue;
      for (const session of peer.sessions) {
        const listed = peerListed(device, session);
        byKey.set(listed.sessionId, device);
        sessions.push(listed);
        const state = peer.states[session.sessionId];
        if (device.online && state !== undefined) states[listed.sessionId] = state;
      }
    }
  return { sessions, states, devices: { self, others, of: (sessionId) => byKey.get(sessionId) ?? null } };
}

export const deviceRank = (devices: SidebarDevices | undefined, sessionId: string): number => {
  const device = devices?.of(sessionId) ?? null;
  return device === null || devices === undefined ? 0 : devices.others.indexOf(device) + 1;
};
