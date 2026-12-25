import { createContext, use, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { pickedPcs, type Pc, type PcPick, type PeerDevice, type PeerProjects, type SessionState } from '@harness/extension-api';
import { deviceColors, type DevicesView, type RemoteWindowView } from '@harness/protocol/devices';
import { compareTextLoose } from '@harness/protocol/list-sort';
import { peerProjectKey } from '@harness/protocol/project-join';
import { colorOf, DeviceIcon } from './icons.tsx';
import { dropLast } from './lastAnswers.ts';
import type { ProjectHomes } from './sidebar.ts';
import { seenPcs, type DevicesState } from './state.ts';

const Devices = createContext<DevicesView | null>(null);

const HomePc = createContext<RemoteWindowView['device'] | null>(null);

const SeenPcs = createContext<readonly PeerDevice[]>([]);

const noDevice: Pc = { deviceId: '', name: 'This PC', online: true, here: true, color: deviceColors[0] };

const AllPcs = createContext<readonly Pc[]>([noDevice]);

export function pcsOf(view: DevicesView | null, peers: readonly PeerDevice[]): readonly Pc[] {
  if (view === null) return [noDevice];
  const { self, devices } = view;
  const all: Pc[] = [
    { deviceId: self.deviceId, name: self.name, online: true, here: true, color: colorOf(self.color, self.deviceId) },
    ...peers.map((peer) => ({ ...peer, here: false, color: colorOf(devices.find((item) => item.deviceId === peer.deviceId)?.color, peer.deviceId) })).sort((a, b) => compareTextLoose(a.name, b.name)),
  ];
  const used = new Set(all.map((pc) => pc.color));
  const given = new Set<string>();
  return all.map((pc) => {
    const color = given.has(pc.color) ? (deviceColors.find((item) => !used.has(item)) ?? pc.color) : pc.color;
    used.add(color);
    given.add(color);
    return { ...pc, color };
  });
}

type Lists = { peers: DevicesState['peers']; homes: ProjectHomes };

const noLists: Lists = { peers: {}, homes: new Map() };

const PeerLists = createContext<Lists>(noLists);

export function DevicesProvider({ view, remote = null, peers = noLists.peers, homes = noLists.homes, children }: { view: DevicesView | null; remote?: RemoteWindowView | null; peers?: DevicesState['peers']; homes?: ProjectHomes; children: ReactNode }) {
  const lists = useMemo(() => ({ peers, homes }), [peers, homes]);
  const seen = useRef<readonly PeerDevice[]>([]);
  const pcs = seenPcs({ view, peers, remote });
  if (JSON.stringify(pcs) !== JSON.stringify(seen.current)) seen.current = pcs;
  const every = useRef<readonly Pc[]>([noDevice]);
  const all = pcsOf(view, seen.current);
  if (JSON.stringify(all) !== JSON.stringify(every.current)) every.current = all;
  const paired = view === null ? null : JSON.stringify(view.devices.flatMap((device) => (device.state === 'trusted' ? [device.deviceId] : [])));
  useEffect(() => {
    if (paired !== null) dropLast(JSON.parse(paired) as string[]);
  }, [paired]);
  return (
    <HomePc value={remote?.device ?? null}>
      <Devices value={view}>
        <SeenPcs value={seen.current}>
          <AllPcs value={every.current}>
            <PeerLists value={lists}>{children}</PeerLists>
          </AllPcs>
        </SeenPcs>
      </Devices>
    </HomePc>
  );
}

export const entryDevice = (entry: object | null): string | null => (entry !== null && 'device' in entry && typeof entry.device === 'string' ? entry.device : null);

export function DeviceMark({ device }: { device: string }) {
  const view = use(Devices);
  const found = view?.devices.find((item) => item.deviceId === device);
  if (view?.self.deviceId === device) return null;
  return (
    <span data-testid="device-mark" className="inline-flex items-center gap-1.5 font-mono text-xs text-muted">
      <DeviceIcon icon={found?.icon} color={found?.color} kind={found?.kind} seed={device} size={12} />
      from {found?.name ?? 'another Device'}
    </span>
  );
}

export const usePeerPcs = (): readonly PeerDevice[] => use(SeenPcs);

export const usePcs = (): readonly Pc[] => use(AllPcs);

export function usePcPick(value: readonly string[] | undefined): PcPick {
  const pcs = usePcs();
  const sign = JSON.stringify(value ?? null);
  return useMemo(() => pickedPcs(pcs, value), [pcs, sign]);
}

export const useHomePc = (): RemoteWindowView['device'] | null => use(HomePc);

export const useThisPc = (): string => use(HomePc)?.name ?? 'this PC';

export function HomeBadge() {
  const home = useHomePc();
  if (home === null) return null;
  return (
    <span data-testid="home-badge" title={`On ${home.name}`} className="inline-flex flex-none">
      <DeviceIcon icon={home.icon} color={home.color} kind={home.kind} seed={home.deviceId} size={12} label={`On ${home.name}`} />
    </span>
  );
}

export function OtherDevice({ device }: { device: string }) {
  const view = use(Devices);
  return view === null || view.self.deviceId === device ? null : <DeviceBadge device={device} />;
}

export function useProjectPcs(): (path: string) => readonly Pc[] {
  const pcs = usePcs();
  const { homes } = use(PeerLists);
  return useMemo(() => {
    const peers = new Map<string, Set<string>>();
    const away = new Set<string>();
    for (const [key, home] of homes) {
      peers.set(home.path, (peers.get(home.path) ?? new Set()).add(key.slice(0, key.indexOf('|'))));
      if (!home.own) away.add(home.path);
    }
    return (path) => pcs.filter((pc) => (pc.here ? !away.has(path) : peers.get(path)?.has(pc.deviceId) === true));
  }, [pcs, homes]);
}

export function usePeerProjects(): PeerProjects {
  const { peers, homes } = use(PeerLists);
  return useMemo(() => {
    const homeOf = (device: string, path: string) => homes.get(peerProjectKey(device, path));
    return {
      home(device, project) {
        const home = homeOf(device, project.path);
        return home === undefined ? { ...project, here: false } : { path: home.path, name: home.name, here: home.own };
      },
      folders(device, paths) {
        const wanted = new Set(paths);
        return [...new Set((peers[device]?.sessions ?? []).flatMap(({ project }) => (wanted.has(homeOf(device, project.path)?.path ?? project.path) ? [project.path] : [])))].sort();
      },
      list(device) {
        const found = new Map<string, { path: string; name: string; sessions: number }>();
        for (const { project } of peers[device]?.sessions ?? []) {
          const { path, name } = project.name === '' ? { path: '', name: 'No Project' } : (homeOf(device, project.path) ?? project);
          found.set(path, { path, name, sessions: (found.get(path)?.sessions ?? 0) + 1 });
        }
        return [...found.values()];
      },
    };
  }, [peers, homes]);
}

export function usePeerCount(counts: (state: SessionState) => boolean): number {
  const pcs = usePeerPcs();
  const { peers } = use(PeerLists);
  return useMemo(
    () =>
      pcs.reduce((sum, pc) => {
        const peer = peers[pc.deviceId];
        if (!pc.online || peer === undefined) return sum;
        const muted = new Set(peer.sessions.flatMap((session) => (session.marks?.muted === true ? [session.sessionId] : [])));
        return sum + Object.entries(peer.states).filter(([sessionId, state]) => !muted.has(sessionId) && counts(state)).length;
      }, 0),
    [pcs, peers, counts],
  );
}

export function DeviceBadge({ device, className = '', color, off = false }: { device: string; className?: string; color?: string; off?: boolean }) {
  const view = use(Devices);
  const found = view?.self.deviceId === device ? view.self : view?.devices.find((item) => item.deviceId === device);
  const name = found?.name ?? (device === noDevice.deviceId ? 'this PC' : 'another Device');
  return (
    <span data-testid="device-badge" title={`On ${name}`} className={`inline-flex flex-none ${className}`}>
      <DeviceIcon icon={found?.icon} color={color ?? found?.color} kind={found?.kind} seed={device} size={12} offline={off} label={`On ${name}`} />
    </span>
  );
}
