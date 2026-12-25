import { origins, type AdminView, type KeepGoingView, type ListedSession, type MarksView, type Origin, type SessionLink, type SessionMarks, type SessionState } from '@harness/protocol/sessions';
import { compareVersions } from '@harness/protocol/versions';
import type { KeepWarmView } from '@harness/protocol/keep-warm';
import { compareTextLoose } from '@harness/protocol/list-sort';
import { joinProjects, peerProjectKey, projectsOf, type OwnProject, type PeerProject, type ProjectHome, type ProjectJoin } from '@harness/protocol/project-join';
import type { DevicesState } from './state.ts';
import type { PeerSession } from '@harness/protocol/devices';

export type RowDevice = { id: string; name: string; icon: string; color: string; kind: string; online: boolean; self: boolean; controls?: boolean; terminals?: boolean; admin?: boolean; older?: boolean; mutes?: boolean };

export type PeerPlace = { device: RowDevice; path: string; name: string; newest: number; gone: boolean };

export type SidebarDevices = { self: RowDevice; others: readonly RowDevice[]; of(sessionId: string): RowDevice | null; placeOf(sessionId: string): PeerPlace | null; places(project: string): readonly PeerPlace[]; away(project: string): boolean };

export type ProjectHomes = ReadonlyMap<string, ProjectHome>;

const peerPrefix = 'peer:';

const firstMuteVersion = '0.12.0';

export const peerKey = (device: string, sessionId: string): string => `${peerPrefix}${device}:${sessionId}`;

export function parsePeerKey(key: string): { device: string; sessionId: string } | null {
  if (!key.startsWith(peerPrefix)) return null;
  const rest = key.slice(peerPrefix.length);
  const at = rest.indexOf(':');
  return at <= 0 ? null : { device: rest.slice(0, at), sessionId: rest.slice(at + 1) };
}

const linkOf = (device: string, link: SessionLink | undefined): SessionLink | null => (link === undefined ? null : link.kind === 'fork' ? { ...link, source: peerKey(device, link.source) } : { ...link, parent: peerKey(device, link.parent) });

const originOf = (origin: string): Origin => ((origins as readonly string[]).includes(origin) ? (origin as Origin) : 'cli');

export function peerListed(device: RowDevice, session: PeerSession, home: ProjectHome | null = null): ListedSession {
  const project = home ?? session.project;
  return {
    sessionId: peerKey(device.id, session.sessionId),
    file: session.file ?? '',
    name: session.name,
    project: project.path === '' ? null : { path: project.path, name: project.name, folderGone: false },
    folder: session.folder,
    worktree: session.worktree ?? null,
    origin: originOf(session.origin),
    device: device.name,
    created: session.created,
    lastActivity: session.lastActivity,
    length: session.length,
    link: linkOf(device.id, session.link),
    ...(session.startedBy === undefined ? {} : { startedBy: session.startedBy }),
  };
}

export type PeerPart = {
  sessions: ListedSession[];
  states: Readonly<Record<string, SessionState>>;
  marks: Readonly<Record<string, SessionMarks>>;
  keepGoing: Readonly<Record<string, KeepGoingView>>;
  keepWarm: Readonly<Record<string, KeepWarmView>>;
  admin: Readonly<Record<string, AdminView>>;
  devices: SidebarDevices | undefined;
};

export function olderDevices(devices: DevicesState): ReadonlySet<string> {
  return new Set(Object.values(devices.peers).flatMap((peer) => (peer.sessions.length > 0 && peer.sessions.every((session) => session.marks === undefined) ? [peer.device] : [])));
}

export const olderText = (name: string): string => `${name} runs an older Harness. Update it there.`;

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

export function peerPart(devices: DevicesState, scope: 'all' | 'this', homes: ProjectHomes = new Map(), older: ReadonlySet<string> = olderDevices(devices)): PeerPart {
  const view = devices.view;
  if (view === null) return { sessions: [], states: {}, marks: {}, keepGoing: {}, keepWarm: {}, admin: {}, devices: undefined };
  const self: RowDevice = { id: view.self.deviceId, name: view.self.name, icon: view.self.icon, color: view.self.color, kind: view.self.kind, online: true, self: true };
  const others = view.devices
    .filter((device) => device.state === 'trusted' && device.kind === 'pc')
    .map((device): RowDevice => ({ id: device.deviceId, name: device.name, icon: device.icon, color: device.color, kind: device.kind, online: devices.peers[device.deviceId]?.online ?? device.online, self: false, ...(device.controls === false ? { controls: false } : {}), ...(device.terminals === false ? { terminals: false } : {}), ...(device.admin === true ? { admin: true } : {}), ...(older.has(device.deviceId) ? { older: true } : {}), ...(device.version != null && compareVersions(device.version, firstMuteVersion) < 0 ? { mutes: false } : {}) }))
    .sort((a, b) => compareTextLoose(a.name, b.name) || (a.id < b.id ? -1 : 1));
  const byKey = new Map<string, PeerPlace>();
  const places = new Map<string, Map<string, PeerPlace>>();
  const sessions: ListedSession[] = [];
  const states: Record<string, SessionState> = {};
  const marks: Record<string, SessionMarks> = {};
  const keepGoing: Record<string, KeepGoingView> = {};
  const keepWarm: Record<string, KeepWarmView> = {};
  const admin: Record<string, AdminView> = {};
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
        const { pinned = false, unimportant = false, archived = false, muted = false } = session.marks ?? {};
        if (pinned || unimportant || archived || muted) marks[listed.sessionId] = { pinned, unimportant, archived, ...(muted ? { muted } : {}) };
        if (session.keepGoing !== undefined) keepGoing[listed.sessionId] = session.keepGoing;
        if (session.keepWarm !== undefined) keepWarm[listed.sessionId] = session.keepWarm;
        if (session.admin !== undefined && device.admin === true) admin[listed.sessionId] = session.admin;
      }
    }
  const lists = new Map([...places].map(([project, found]): [string, PeerPlace[]] => [project, [...found.values()].sort((a, b) => others.indexOf(a.device) - others.indexOf(b.device) || compareTextLoose(a.path, b.path))]));
  const away = new Set([...homes.values()].flatMap((home) => (home.own ? [] : [home.path])));
  return { sessions, states, marks, keepGoing, keepWarm, admin, devices: { self, others, of: (sessionId) => byKey.get(sessionId)?.device ?? null, placeOf: (sessionId) => byKey.get(sessionId) ?? null, places: (project) => lists.get(project) ?? noPlaces, away: (project) => away.has(project) } };
}

export type KnownSessions = { sessions: ReadonlyMap<string, ListedSession>; states: Readonly<Record<string, SessionState>>; marks: MarksView; keepGoing: Readonly<Record<string, KeepGoingView>>; keepWarm: Readonly<Record<string, KeepWarmView>>; admin: Readonly<Record<string, AdminView>> };

export function withPeers(own: KnownSessions, peers: PeerPart): KnownSessions {
  if (peers.sessions.length === 0) return own;
  const placed = Object.entries(peers.marks).map(([id, mark]) => {
    const position = own.marks.sessions[id]?.position;
    return [id, position === undefined ? mark : { ...mark, position }] as const;
  });
  return {
    sessions: new Map([...own.sessions, ...peers.sessions.map((session) => [session.sessionId, session] as const)]),
    states: { ...own.states, ...peers.states },
    marks: { ...own.marks, sessions: { ...own.marks.sessions, ...Object.fromEntries(placed) } },
    keepGoing: { ...own.keepGoing, ...peers.keepGoing },
    keepWarm: { ...own.keepWarm, ...peers.keepWarm },
    admin: { ...own.admin, ...peers.admin },
  };
}

export const deviceRank = (devices: SidebarDevices | undefined, sessionId: string): number => {
  const device = devices?.of(sessionId) ?? null;
  return device === null || devices === undefined ? 0 : devices.others.indexOf(device) + 1;
};
