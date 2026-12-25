import { heldDefaults, heldFolder, type EngineDefaults, type NewSessionState } from '@harness/protocol/launch';
import { homeOf, noNetworks, type FolderHome, type Networks, type PathPlace } from '@harness/protocol/network-paths';
import { folderKey, type OwnProject } from '@harness/protocol/project-join';
import type { ProjectChoice } from '../LaunchOptions.tsx';
import { peerKey, type ProjectHomes, type RowDevice, type SidebarDevices } from './sidebar.ts';

export type FormRow = { key: string; device: RowDevice; path: string; name: string; home: string; newest: number };

export type FormPlaces = { devices: readonly RowDevice[]; rows: readonly FormRow[]; networks?: Networks };

type Place = Pick<NewSessionState, 'folder' | 'away'>;

export const formFolder = ({ folder, away }: Place): string | null => (away === undefined ? folder : away.folder === null ? null : peerKey(away.device, away.folder));

export function formPlaces(projects: readonly ProjectChoice[], own: readonly OwnProject[], homes: ProjectHomes, devices: SidebarDevices | undefined, viewer: string | null = null, networks: Networks = noNetworks): FormPlaces | undefined {
  const others = devices?.others.filter((device) => device.id !== viewer) ?? [];
  if (devices === undefined) return undefined;
  const known = new Map(own.map((project) => [project.path, project]));
  const names = new Set([...projects.map((project) => project.path), ...[...homes.values()].map((home) => home.path)]);
  const rows = new Map<string, FormRow>();
  const add = (row: Omit<FormRow, 'key'>): void => {
    const key = `${row.device.id}|${folderKey(row.path)}`;
    if (!rows.has(key)) rows.set(key, { key: row.device.self ? row.path : peerKey(row.device.id, row.path), ...row });
  };
  for (const home of names) for (const place of devices.places(home)) if (!place.gone && others.includes(place.device)) add({ device: place.device, path: place.path, name: place.name, home, newest: place.newest });
  for (const { path, name } of projects) {
    const { on, newest = 0 } = known.get(path) ?? {};
    const device = others.find((item) => item.id === on?.device);
    add({ device: device ?? devices.self, path: device === undefined || on === undefined ? path : on.path, name, home: path, newest });
  }
  return { devices: [devices.self, ...others], rows: [...rows.values()].sort((a, b) => b.newest - a.newest), networks };
}

export function homeIn(folder: string, places: FormPlaces | undefined): FolderHome {
  const home = homeOf(folder, places?.networks ?? noNetworks);
  return home.device === null || places?.devices.some((device) => device.id === home.device) === true ? home : { device: null, path: folder };
}

export const deviceOf = (state: Place, { devices }: FormPlaces): RowDevice | undefined => devices.find((device) => (state.away === undefined ? device.self : device.id === state.away.device));

export const rowsOn = ({ rows }: FormPlaces, device: RowDevice): FormRow[] => rows.filter((row) => row.device.id === device.id);

const sameFolder = (a: string, b: string): boolean => folderKey(a) === folderKey(b);

export function rowOf(state: Place, places: FormPlaces): FormRow | undefined {
  const device = deviceOf(state, places);
  const folder = state.away === undefined ? state.folder : state.away.folder;
  return device === undefined || folder === null ? undefined : rowsOn(places, device).find((row) => sameFolder(row.path, folder));
}

export function withPlace(state: NewSessionState, projects: readonly ProjectChoice[], places: FormPlaces | undefined): NewSessionState {
  const device = places === undefined ? undefined : deviceOf(state, places);
  if (state.away !== undefined && (places === undefined || device !== undefined)) {
    const first = state.away.folder === null && places !== undefined && device !== undefined ? rowsOn(places, device)[0] : undefined;
    return first === undefined ? state : { ...state, away: { ...state.away, folder: first.path } };
  }
  const { away: _gone, ...own } = state;
  const first = places === undefined ? projects[0] : places.rows.find((row) => row.device.self);
  return own.folder === null && first !== undefined ? { ...own, folder: first.path } : state.away === undefined ? state : own;
}

export function readyForm(state: NewSessionState, defaults: EngineDefaults | null, git: boolean | null): NewSessionState {
  const folder = heldFolder(state);
  return { ...state, ...(git === false ? { worktree: false } : {}), ...(defaults === null || folder === null || heldDefaults(state) !== null ? {} : { held: { ...defaults, folder } }) };
}

export function rowsOnlyOn(places: FormPlaces, device: RowDevice, picked: RowDevice): FormRow[] {
  const here = new Set(rowsOn(places, picked).map((row) => row.home));
  return rowsOn(places, device).filter((row) => !here.has(row.home));
}

export function placedOn(state: NewSessionState, { device, path }: { device: string | null; path: string | null }): NewSessionState {
  const { away, ...own } = state;
  if (device === null) return { ...own, folder: path, worktreeFolder: own.folder === path ? own.worktreeFolder : null };
  return { ...own, away: { device, folder: path, worktreeFolder: null, extraFolders: away?.device === device ? away.extraFolders : [] } };
}

export const placedAt = (state: NewSessionState, { device, path }: FormRow): NewSessionState => placedOn(state, { device: device.self ? null : device.id, path });

export const twinOn = (row: FormRow | undefined, device: RowDevice | undefined, places: FormPlaces): FormRow | undefined => (row === undefined || device === undefined ? undefined : rowsOn(places, device).find((item) => item.home === row.home));

export function pathPlaces(from: Place, to: Place, places: FormPlaces): { from: PathPlace; to: PathPlace } {
  const home = rowOf(from, places)?.home;
  const same = home !== undefined && home === rowOf(to, places)?.home;
  const placeOf = ({ folder, away }: Place): PathPlace => ({ device: away?.device ?? null, folder: same ? (away === undefined ? folder : away.folder) : null });
  return { from: placeOf(from), to: placeOf(to) };
}

export const pastePlaces = (to: Place, places: FormPlaces): { from: PathPlace; to: PathPlace } => pathPlaces({ folder: twinOn(rowOf(to, places), places.devices[0], places)?.path ?? null }, to, places);

export function movedTo(state: NewSessionState, device: RowDevice, places: FormPlaces): NewSessionState {
  if (deviceOf(state, places) === device) return state;
  const twinOf = (row: FormRow | undefined): FormRow | undefined => twinOn(row, device, places);
  const twin = twinOf(rowOf(state, places));
  const { away, moved, ...own } = state;
  const asMoved = moved?.to === formFolder(state);
  const withLeft = (next: NewSessionState): NewSessionState => ({ ...next, moved: { to: formFolder(next), left: away ?? moved?.left } });
  if (device.self) return withLeft(asMoved || twin === undefined ? own : placedAt(own, twin));
  const left = moved?.left?.device === device.id && moved.left.folder !== null && (asMoved || twin === undefined) ? moved.left : undefined;
  const next = twin ?? rowsOn(places, device)[0];
  const along = (away?.extraFolders ?? own.extraFolders).flatMap((folder) => twinOf(rowOf(away === undefined ? { folder } : { folder: null, away: { ...away, folder } }, places))?.path ?? []);
  return withLeft({
    ...own,
    away: {
      device: device.id,
      folder: left?.folder ?? next?.path ?? null,
      worktreeFolder: left?.worktreeFolder ?? null,
      extraFolders: [...new Set([...(left?.extraFolders ?? []), ...along])],
    },
  });
}
