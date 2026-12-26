import { createContext, use, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { pickedPcs, type Pc, type PcBase, type PcPick, type PeerDevice, type PeerProjects, type SessionState } from '@harness/extension-api';
import { deviceColors, type DevicesView, type DeviceSummary, type RemoteWindowView } from '@harness/protocol/devices';
import { compareTextLoose } from '@harness/protocol/list-sort';
import { peerProjectKey } from '@harness/protocol/project-join';
import { colorOf, DeviceIcon } from './icons.tsx';
import { dropLast } from './lastAnswers.ts';
import type { ProjectHomes } from './sidebar.ts';
import { panelPeers, seenPcs, type DevicesState } from './state.ts';

const Devices = createContext<DevicesView | null>(null);

const HomePc = createContext<RemoteWindowView['device'] | null>(null);

const SeenPcs = createContext<readonly PeerDevice[]>([]);

const noDevice: Pc = { deviceId: '', name: 'This PC', online: true, here: true, color: deviceColors[0] };

const AllPcs = createContext<readonly Pc[]>([noDevice]);

type PanelList = { pcs: readonly Pc[]; own: string };

const Panels = createContext<PanelList>({ pcs: [noDevice], own: noDevice.deviceId });

type PanelView = PanelList & { session: string | null; next?: string | null };

const Panel = createContext<PanelView | null>(null);

const HostPc = createContext<DeviceSummary | null>(null);

export function pcsOf(view: DevicesView | null, peers: readonly PeerDevice[], host: DeviceSummary | null = null): readonly Pc[] {
  if (view === null) return [noDevice];
  const { self, devices } = view;
  const own: Pc = { deviceId: self.deviceId, name: self.name, online: true, here: true, color: colorOf(self.color, self.deviceId) };
  const others = peers.map((peer): Pc => ({ ...peer, here: false, color: colorOf(devices.find((item) => item.deviceId === peer.deviceId)?.color, peer.deviceId) }));
  const byName = (a: Pc, b: Pc): number => compareTextLoose(a.name, b.name);
  const all: Pc[] = host === null ? [own, ...others.sort(byName)] : [{ deviceId: host.deviceId, name: host.name, online: true, here: false, color: colorOf(host.color, host.deviceId) }, ...[own, ...others].sort(byName)];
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

const useSame = <T,>(value: T): T => {
  const kept = useRef(value);
  if (JSON.stringify(value) !== JSON.stringify(kept.current)) kept.current = value;
  return kept.current;
};

export function DevicesProvider({ view, remote = null, peers = noLists.peers, homes = noLists.homes, host = null, children }: { view: DevicesView | null; remote?: RemoteWindowView | null; peers?: DevicesState['peers']; homes?: ProjectHomes; host?: DeviceSummary | null; children: ReactNode }) {
  const lists = useMemo(() => ({ peers, homes }), [peers, homes]);
  const seen = useSame(seenPcs({ view, peers, remote }));
  const every = useSame(pcsOf(view, seen));
  const panels = useSame<PanelList>(host === null ? { pcs: every, own: every[0]?.deviceId ?? '' } : { pcs: pcsOf(view, panelPeers({ view, peers, remote }), host), own: host.deviceId });
  const paired = view === null ? null : JSON.stringify(view.devices.flatMap((device) => (device.state === 'trusted' ? [device.deviceId] : [])));
  useEffect(() => {
    if (paired !== null) dropLast(JSON.parse(paired) as string[]);
  }, [paired]);
  return (
    <HomePc value={remote?.device ?? null}>
      <Devices value={view}>
        <SeenPcs value={seen}>
          <AllPcs value={every}>
            <Panels value={panels}>
              <HostPc value={host}>
                <PeerLists value={lists}>{children}</PeerLists>
              </HostPc>
            </Panels>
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

export function PanelPcs({ session, children }: { session?: string | null; children: ReactNode }) {
  const { pcs, own } = use(Panels);
  const at = session === undefined ? null : (session ?? pcs.find((pc) => pc.here)?.deviceId ?? own);
  const panel = useMemo(() => ({ pcs, own, session: at }), [pcs, own, at]);
  return <Panel value={panel}>{children}</Panel>;
}

export const usePanelPcs = (): PanelView | null => use(Panel);

export function HeldPanel({ on, children }: { on: boolean; children: ReactNode }) {
  const panel = usePanelPcs();
  const last = useRef(panel?.session ?? null);
  if (!on) last.current = panel?.session ?? null;
  const session = last.current;
  const held = useMemo(() => (panel === null || panel.session === session ? panel : { ...panel, session, next: panel.session }), [panel, session]);
  return <Panel value={held}>{children}</Panel>;
}

export function useListedPcs(): readonly Pc[] {
  const every = usePcs();
  return usePanelPcs()?.pcs ?? every;
}

export function usePcPick(value: readonly string[] | undefined, base?: PcBase): PcPick {
  const panel = usePanelPcs();
  const pcs = useListedPcs();
  const sign = JSON.stringify(value ?? null);
  return useMemo(() => {
    const at = (session: string | null): PcPick => pickedPcs(pcs, value, { ...(base === undefined ? {} : { base }), ...(panel === null ? {} : { own: panel.own, session }) });
    const pick = at(panel?.session ?? null);
    if (panel?.next === undefined) return pick;
    const next = at(panel.next);
    return { ...pick, here: pick.here || next.here, peers: [...new Set([...pick.peers, ...next.peers])] };
  }, [pcs, sign, base, panel]);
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
  const host = use(HostPc);
  const found = view?.self.deviceId === device ? view.self : host?.deviceId === device ? host : view?.devices.find((item) => item.deviceId === device);
  const name = found?.name ?? (device === noDevice.deviceId ? 'this PC' : 'another Device');
  return (
    <span data-testid="device-badge" title={`On ${name}`} className={`inline-flex flex-none ${className}`}>
      <DeviceIcon icon={found?.icon} color={color ?? found?.color} kind={found?.kind} seed={device} size={12} offline={off} label={`On ${name}`} />
    </span>
  );
}
