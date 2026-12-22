import { origins, type ListedSession, type Origin, type SessionState } from '@harness/protocol/sessions';
import { compareTextLoose } from '@harness/protocol/list-sort';
import { joinProjects, peerProjectKey, projectsOf, type OwnProject, type PeerProject, type ProjectHome, type ProjectJoin } from '@harness/protocol/project-join';
import type { DevicesState } from './state.ts';
import type { PeerSession } from '@harness/protocol/devices';

export type RowDevice = { id: string; name: string; icon: string; color: string; kind: string; online: boolean; self: boolean; controls?: boolean };

export type PeerPlace = { device: RowDevice; path: string; name: string; newest: number; gone: boolean };

export type SidebarDevices = { self: RowDevice; others: readonly RowDevice[]; of(sessionId: string): RowDevice | null; placeOf(sessionId: string): PeerPlace | null; places(project: string): readonly PeerPlace[]; away(project: string): boolean };

export type ProjectHomes = ReadonlyMap<string, ProjectHome>;

const peerPrefix = 'peer:';

export const peerKey = (device: string, sessionId: string): string => `${peerPrefix}${device}:${sessionId}`;

export function parsePeerKey(key: string): { device: string; sessionId: string } | null {
  if (!key.startsWith(peerPrefix)) return null;
  const rest = key.slice(peerPrefix.length);
  const at = rest.indexOf(':');
  return at <= 0 ? null : { device: rest.slice(0, at), sessionId: rest.slice(at + 1) };
}

const originOf = (origin: string): Origin => ((origins as readonly string[]).includes(origin) ? (origin as Origin) : 'cli');

export function peerListed(device: RowDevice, session: PeerSession, home: ProjectHome | null = null): ListedSession {
  const project = home ?? session.project;
  return {
    sessionId: peerKey(device.id, session.sessionId),
    file: '',
    name: session.name,
    project: project.path === '' ? null : { path: project.path, name: project.name, folderGone: false },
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

const noPlaces: readonly PeerPlace[] = [];

export const offWhy = (device: RowDevice): string | undefined => (!device.online ? 'offline' : device.controls === false ? 'not shared' : undefined);

export const offOf = (device: RowDevice): { off?: string } => {
  const why = offWhy(device);
  return why === undefined ? {} : { off: why === 'offline' ? `${device.name} is offline` : `${device.name} does not share Control with this PC` };
};

function shownPeers(devices: DevicesState): string[] {
  const remote = devices.remote;
  if (remote !== null && remote.via !== null) return [];
  return (devices.view?.devices ?? []).flatMap((device) => (device.state === 'trusted' && device.kind === 'pc' && device.deviceId !== remote?.viewer && devices.peers[device.deviceId] !== undefined ? [device.deviceId] : []));
}

export const peerProjects = (devices: DevicesState): PeerProject[] => shownPeers(devices).flatMap((device) => projectsOf(devices.peers[device]?.sessions ?? []).map((project): PeerProject => ({ ...project, device })));

export function homesOf(peers: readonly PeerProject[], own: readonly OwnProject[], joins: readonly ProjectJoin[], before: ProjectHomes): ProjectHomes {
  const next = joinProjects(own, peers, joins, before);
  return next.size === before.size && [...next].every(([key, home]) => JSON.stringify(before.get(key)) === JSON.stringify(home)) ? before : next;
}

export function peerPart(devices: DevicesState, scope: 'all' | 'this', homes: ProjectHomes = new Map()): PeerPart {
  const view = devices.view;
  if (view === null) return { sessions: [], states: {}, devices: undefined };
  const self: RowDevice = { id: view.self.deviceId, name: view.self.name, icon: view.self.icon, color: view.self.color, kind: view.self.kind, online: true, self: true };
  const others = view.devices
    .filter((device) => device.state === 'trusted' && device.kind === 'pc')
    .map((device): RowDevice => ({ id: device.deviceId, name: device.name, icon: device.icon, color: device.color, kind: device.kind, online: devices.peers[device.deviceId]?.online ?? device.online, self: false, ...(device.controls === false ? { controls: false } : {}) }))
    .sort((a, b) => compareTextLoose(a.name, b.name) || (a.id < b.id ? -1 : 1));
  const byKey = new Map<string, PeerPlace>();
  const places = new Map<string, Map<string, PeerPlace>>();
  const sessions: ListedSession[] = [];
  const states: Record<string, SessionState> = {};
  const shown = new Set(scope === 'all' ? shownPeers(devices) : []);
  if (shown.size > 0)
    for (const device of others) {
      const peer = devices.peers[device.id];
      if (peer === undefined || !shown.has(device.id)) continue;
      for (const session of peer.sessions) {
        const home = homes.get(peerProjectKey(device.id, session.project.path)) ?? null;
        const listed = peerListed(device, session, home);
        const at = listed.project?.path ?? '';
        const here = places.get(at) ?? new Map<string, PeerPlace>();
        const key = peerProjectKey(device.id, session.project.path);
        const place = here.get(key) ?? { device, path: session.project.path, name: session.project.name, newest: 0, gone: session.project.gone === true };
        place.newest = Math.max(place.newest, session.lastActivity ?? 0);
        places.set(at, here.set(key, place));
        byKey.set(listed.sessionId, place);
        sessions.push(listed);
        const state = peer.states[session.sessionId];
        if (device.online && state !== undefined) states[listed.sessionId] = state;
      }
    }
  const lists = new Map([...places].map(([project, found]): [string, PeerPlace[]] => [project, [...found.values()].sort((a, b) => others.indexOf(a.device) - others.indexOf(b.device) || compareTextLoose(a.path, b.path))]));
  const away = new Set([...homes.values()].flatMap((home) => (home.own ? [] : [home.path])));
  return { sessions, states, devices: { self, others, of: (sessionId) => byKey.get(sessionId)?.device ?? null, placeOf: (sessionId) => byKey.get(sessionId) ?? null, places: (project) => lists.get(project) ?? noPlaces, away: (project) => away.has(project) } };
}

export const deviceRank = (devices: SidebarDevices | undefined, sessionId: string): number => {
  const device = devices?.of(sessionId) ?? null;
  return device === null || devices === undefined ? 0 : devices.others.indexOf(device) + 1;
};
