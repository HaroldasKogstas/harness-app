import { createContext, use, useMemo, useRef, type ReactNode } from 'react';
import type { PeerDevice, PeerProjects, SessionState } from '@harness/extension-api';
import type { DevicesView, RemoteWindowView } from '@harness/protocol/devices';
import { peerProjectKey } from '@harness/protocol/project-join';
import { DeviceIcon } from './icons.tsx';
import type { ProjectHomes } from './sidebar.ts';
import { seenPcs, type DevicesState } from './state.ts';

const Devices = createContext<DevicesView | null>(null);

const HomePc = createContext<RemoteWindowView['device'] | null>(null);

const SeenPcs = createContext<readonly PeerDevice[]>([]);

type Lists = { peers: DevicesState['peers']; homes: ProjectHomes };

const noLists: Lists = { peers: {}, homes: new Map() };

const PeerLists = createContext<Lists>(noLists);

export function DevicesProvider({ view, remote = null, peers = noLists.peers, homes = noLists.homes, children }: { view: DevicesView | null; remote?: RemoteWindowView | null; peers?: DevicesState['peers']; homes?: ProjectHomes; children: ReactNode }) {
  const lists = useMemo(() => ({ peers, homes }), [peers, homes]);
  const seen = useRef<readonly PeerDevice[]>([]);
  const pcs = seenPcs({ view, peers, remote });
  if (JSON.stringify(pcs) !== JSON.stringify(seen.current)) seen.current = pcs;
  return (
    <HomePc value={remote?.device ?? null}>
      <Devices value={view}>
        <SeenPcs value={seen.current}>
          <PeerLists value={lists}>{children}</PeerLists>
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
    <span data-testid="device-mark" className="inline-flex items-center gap-1.5 font-mono text-[11px] text-muted">
      <DeviceIcon icon={found?.icon} color={found?.color} kind={found?.kind} seed={device} size={12} />
      from {found?.name ?? 'another Device'}
    </span>
  );
}

export const usePeerPcs = (): readonly PeerDevice[] => use(SeenPcs);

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
    };
  }, [peers, homes]);
}

export function usePeerCount(counts: (state: SessionState) => boolean): number {
  const pcs = usePeerPcs();
  const { peers } = use(PeerLists);
  return pcs.reduce((sum, pc) => sum + (pc.online ? Object.values(peers[pc.deviceId]?.states ?? {}).filter(counts).length : 0), 0);
}

export function DeviceBadge({ device, className = '' }: { device: string; className?: string }) {
  const view = use(Devices);
  const found = view?.devices.find((item) => item.deviceId === device);
  const name = found?.name ?? 'another Device';
  return (
    <span data-testid="device-badge" title={`On ${name}`} className={`inline-flex flex-none ${className}`}>
      <DeviceIcon icon={found?.icon} color={found?.color} kind={found?.kind} seed={device} size={12} label={`On ${name}`} />
    </span>
  );
}
