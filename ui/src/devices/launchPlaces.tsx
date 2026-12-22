import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientMessage, ServerMessage } from '@harness/protocol';
import type { DevicePlaces } from '@harness/protocol/devices';
import type { WorktreeRow } from '@harness/protocol/launch';
import { folderKey, type OwnProject } from '@harness/protocol/project-join';
import type { ProjectChoice } from '../LaunchOptions.tsx';
import { DeviceIcon } from './icons.tsx';
import { offWhy, type PeerPlace, type ProjectHomes, type RowDevice, type SidebarDevices } from './sidebar.ts';

export type FolderChoice = ProjectChoice & { value: string; devices: RowDevice[]; title: string; off?: string; away?: PeerPlace };

export type RemotePick = { device: string; folder: string; place?: string; fresh?: boolean; terminal?: boolean };

export type PlaceSection = { device: RowDevice; folder: string; name: string | null; off: string | null; reading: boolean; git: boolean; rows: WorktreeRow[] };

const usable = (place: PeerPlace): boolean => offWhy(place.device) === undefined;

export type LaunchLists = { rows: FolderChoice[]; devices: RowDevice[]; on: ReadonlySet<string> };

const offId = (device: RowDevice): string => (device.self ? 'self' : device.id);

const devicesOn = (devices: readonly RowDevice[], off: readonly string[]): RowDevice[] => {
  const on = devices.filter((device) => !off.includes(offId(device)));
  return on.length === 0 ? [...devices] : on;
};

export function nextDevicesOff(devices: readonly RowDevice[], off: readonly string[], device: RowDevice, only: boolean): string[] {
  const on = devicesOn(devices, off);
  const next = only ? [device] : on.includes(device) ? on.filter((item) => item !== device) : [...on, device];
  if (next.length === 0) return [];
  return [...off.filter((id) => !devices.some((item) => offId(item) === id)), ...devices.filter((item) => !next.includes(item)).map(offId)];
}

export function launchLists(projects: readonly ProjectChoice[], own: readonly OwnProject[], homes: ProjectHomes, devices: SidebarDevices | undefined, off: readonly string[] = []): LaunchLists | undefined {
  if (devices === undefined || devices.others.length === 0) return undefined;
  const newest = new Map(own.map((project) => [project.path, project.newest]));
  const here = new Set(projects.map((project) => project.path));
  const all = [
    ...projects.map((project) => ({ home: project.path, name: project.name, own: true, places: devices.places(project.path).filter((place) => !place.gone) })),
    ...[...new Map([...homes.values()].map((home) => [home.path, home])).values()].filter((home) => !here.has(home.path)).map((home) => ({ home: home.path, name: home.name, own: false, places: devices.places(home.path).filter((place) => !place.gone) })),
  ];
  const having = [devices.self, ...devices.others].filter((device) => all.some((project) => (device.self && project.own) || project.places.some((place) => place.device === device)));
  const on = new Set(devicesOn(having, off).map((device) => device.id));
  const rows = all.flatMap((project): Array<FolderChoice & { at: number }> => {
    const ownOn = project.own && on.has(devices.self.id);
    const places = project.places.filter((place) => on.has(place.device.id));
    const away = ownOn ? undefined : [...places].sort((a, b) => Number(usable(b)) - Number(usable(a)) || b.newest - a.newest)[0];
    if (!ownOn && away === undefined) return [];
    const why = away === undefined ? undefined : offWhy(away.device);
    return [
      {
        name: project.name,
        path: away?.path ?? project.home,
        value: away === undefined ? project.home : `away:${project.home}`,
        devices: [...(ownOn ? [devices.self] : []), ...new Set(places.map((place) => place.device))],
        title: [...(ownOn ? [`${project.home} on ${devices.self.name}`] : []), ...places.map((place) => `${place.path} on ${place.device.name}`)].join('\n'),
        ...(away === undefined ? {} : { away }),
        ...(why === undefined ? {} : { off: why }),
        at: Math.max(ownOn ? (newest.get(project.home) ?? 0) : 0, ...places.map((place) => place.newest)),
      },
    ];
  });
  return { rows: rows.sort((a, b) => b.at - a.at).map(({ at: _at, ...row }) => row), devices: having, on };
}

export function DeviceFilter({ lists, onToggle }: { lists: LaunchLists; onToggle(device: RowDevice, only: boolean): void }) {
  if (lists.devices.length < 2) return null;
  return (
    <div role="group" aria-label="Devices" className="flex h-8 self-start overflow-hidden rounded-[3px] border border-line2">
      {lists.devices.map((device) => {
        const on = lists.on.has(device.id);
        return (
          <button
            key={device.id}
            type="button"
            aria-label={device.name}
            aria-pressed={on}
            title={`${device.name}${device.online ? '' : ', offline'}: its Projects ${on ? 'show' : 'are hidden'}`}
            onClick={(event) => onToggle(device, event.ctrlKey)}
            className={`grid w-10 place-items-center ${on ? 'bg-raised shadow-[inset_0_-2px_0_var(--acc)]' : 'opacity-65 hover:opacity-100'}`}
          >
            <DeviceIcon icon={device.icon} color={device.color} kind={device.kind} seed={device.id} size={15} offline={!on || !device.online} />
          </button>
        );
      })}
    </div>
  );
}

export const DeviceIcons = ({ devices, columns = devices }: { devices: readonly RowDevice[]; columns?: readonly RowDevice[] }) => (
  <span className="flex flex-none items-center gap-1">
    {columns.map((device) => !devices.includes(device) ? <span key={device.id} className="w-[13px]" /> : (
      <DeviceIcon key={device.id} icon={device.icon} color={device.color} kind={device.kind} seed={device.id} size={13} offline={!device.online} label={device.name} />
    ))}
  </span>
);

const askMs = 10_000;

const keyOf = (device: string, folder: string): string => `${device}|${folderKey(folder)}`;

export type PlacesLink = { sections(folder: string | null): PlaceSection[]; ask(folder: string): void; receive(message: ServerMessage): void };

export function useDevicePlaces(post: (message: ClientMessage) => void, devices: SidebarDevices | undefined): PlacesLink {
  const [answers, setAnswers] = useState<Readonly<Record<string, DevicePlaces>>>({});
  const asked = useRef(new Map<number, { key: string; at: number }>());
  const count = useRef(0);
  const latest = useRef({ post, devices });
  latest.current = { post, devices };
  const receive = useCallback((message: ServerMessage) => {
    if (message.type !== 'device-places-result') return;
    const key = asked.current.get(message.id)?.key;
    asked.current.delete(message.id);
    if (key === undefined) return;
    const { type: _type, id: _id, ...answer } = message;
    setAnswers((current) => (answer.state !== 'ok' && current[key]?.state === 'ok' ? current : { ...current, [key]: answer }));
  }, []);
  const ask = useCallback((folder: string) => {
    for (const place of latest.current.devices?.places(folder) ?? []) {
      const key = keyOf(place.device.id, place.path);
      if (place.gone || !usable(place) || [...asked.current.values()].some((item) => item.key === key && Date.now() - item.at < askMs)) continue;
      count.current += 1;
      asked.current.set(count.current, { key, at: Date.now() });
      latest.current.post({ type: 'device-places', id: count.current, device: place.device.id, folder: place.path });
    }
  }, []);
  const sections = (folder: string | null): PlaceSection[] => {
    const places = (folder === null ? [] : (devices?.places(folder) ?? [])).filter((place) => !place.gone);
    return places.map((place) => {
      const answer = answers[keyOf(place.device.id, place.path)];
      const off = offWhy(place.device) ?? (answer?.state === 'refused' ? 'not shared' : null);
      const twice = places.filter((other) => other.device.id === place.device.id).length > 1;
      return { device: place.device, folder: place.path, name: twice ? place.name : null, off, reading: off === null && answer === undefined, git: answer?.git === true, rows: answer?.places ?? [] };
    });
  };
  return { sections, ask, receive };
}

export function useAskPlaces(link: PlacesLink, folder: string | null, devices: SidebarDevices | undefined): void {
  const { ask } = link;
  const live = (folder === null ? [] : (devices?.places(folder) ?? [])).filter(usable).map((place) => keyOf(place.device.id, place.path)).join('\n');
  useEffect(() => {
    if (folder === null || live === '') return;
    ask(folder);
    const again = (): void => ask(folder);
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [ask, folder, live]);
}
