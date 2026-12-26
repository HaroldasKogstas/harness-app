import { z } from 'zod';
import { DeviceId } from './devices.ts';
import type { OwnProject } from './project-join.ts';

export const ComputerName = z.string().regex(/^(?!\d+$|0x|localhost$)[a-z0-9_][a-z0-9_-]{0,62}$/);

export const SharedFolder = z.object({
  name: z.string().regex(/^(?!(?:pipe|mailslot|\.+)$)[^\\/:*?"<>|\u0000-\u001f]{0,79}[^\\/:*?"<>|\u0000-\u001f$]$/i),
  path: z.string().max(260).regex(/^[A-Za-z]:\\[^/:*?"<>|\u0000-\u001f]*$/),
});

export type SharedFolder = z.infer<typeof SharedFolder>;

export type PcNetwork = { computer: string; folders: readonly SharedFolder[] };

export const sharedFolderLimit = 50;

export const MappedDrive = z.object({ letter: z.string().regex(/^[A-Z]$/), target: z.string().max(400).regex(/^\\\\[^\\/]+\\[^\\/]+(?:\\[^/:*?"<>|\u0000-\u001f]*)?$/) });

export type MappedDrive = z.infer<typeof MappedDrive>;

export type Networks = { own: PcNetwork | null; drives: readonly MappedDrive[]; pcs: ReadonlyArray<{ device: string; network: PcNetwork; names?: readonly string[] }> };

export type FolderHome = { device: string | null; path: string };

export const noNetworks: Networks = { own: null, drives: [], pcs: [] };

export const PathPlace = z.object({ device: DeviceId.nullable(), folder: z.string().min(1).max(1000).nullable() });

export type PathPlace = z.infer<typeof PathPlace>;

export const PathAction = z.enum(['open-in-editor', 'show-in-explorer', 'open']);

export type PathAction = z.infer<typeof PathAction>;

export type PathMove = { index: number; path: string; to: string };

export type PathStay = { path: string; file: string; folder: boolean };

export type PathMoves = { moves: PathMove[]; stays: PathStay[] };

export const noMoves: PathMoves = { moves: [], stays: [] };

const networkPath = /^\\\\([^\\/]+)[\\/]+([^\\/]+)([\\/][^]*)?$/;

const base = (folder: string): string => folder.replace(/[\\/]+$/, '');

export const isNetworkPath = (text: string): boolean => /^\\\\[\w-]+[\\/]/.test(text);

export function restIn(folder: string, file: string): string | null {
  const at = base(folder).replaceAll('/', '\\');
  const item = file.replaceAll('/', '\\');
  if (item.toLowerCase() === at.toLowerCase()) return '';
  return item.toLowerCase().startsWith(`${at.toLowerCase()}\\`) ? item.slice(at.length) : null;
}

export function sharedPathOf(file: string, pc: PcNetwork | null): string | null {
  const held = (pc?.folders ?? []).flatMap((folder) => {
    const rest = restIn(folder.path, file);
    return rest === null ? [] : [{ folder, rest }];
  });
  const [best] = held.sort((a, b) => b.folder.path.length - a.folder.path.length);
  return pc === null || best === undefined ? null : `\\\\${pc.computer}\\${best.folder.name}${best.rest}`;
}

export function ownPathOf(text: string, pc: PcNetwork | null): string | null {
  const [, host = '', share = '', rest = ''] = networkPath.exec(text) ?? [];
  if (pc === null || host.toLowerCase() !== pc.computer || /["*<>?|:\u0000-\u001f]/.test(rest) || rest.split(/[\\/]/).includes('..')) return null;
  const folder = pc.folders.find((item) => item.name.toLowerCase() === share.toLowerCase());
  if (folder === undefined) return null;
  return rest === '' ? folder.path : `${base(folder.path)}\\${rest.replace(/^[\\/]+/, '')}`;
}

export function byComputer(text: string, pcs: Networks['pcs']): string {
  const host = networkPath.exec(text)?.[1] ?? '';
  const [pc, more] = pcs.filter(({ names }) => names?.includes(host.toLowerCase()) === true);
  return pc === undefined || more !== undefined ? text : `\\\\${pc.network.computer}${text.slice(2 + host.length)}`;
}

const driveOf = (text: string, drives: readonly MappedDrive[]): MappedDrive | undefined => (/^[A-Za-z]:(?:[\\/]|$)/.test(text) ? drives.find((drive) => drive.letter === text[0]?.toUpperCase()) : undefined);

export function homeOf(text: string, { own, drives, pcs }: Networks): FolderHome {
  const drive = driveOf(text, drives);
  const file = byComputer(drive === undefined ? text : `${base(drive.target)}${text.slice(2)}`, pcs);
  const here = ownPathOf(file, own);
  if (here !== null) return { device: null, path: here };
  const [home, more] = pcs.flatMap(({ device, network }) => {
    const path = ownPathOf(file, network);
    return path === null ? [] : [{ device, path }];
  });
  return home === undefined || more !== undefined ? { device: null, path: text } : home;
}

export type OnDrive = { path: string; target: string };

export function onDrive(shared: string, { drives, pcs }: Networks): OnDrive | null {
  const [drive] = drives
    .flatMap(({ letter, target }) => {
      const named = byComputer(target, pcs);
      const rest = restIn(named, shared);
      return rest === null ? [] : [{ path: `${letter}:${rest === '' ? '\\' : rest}`, target: `${base(target)}${rest}`, length: named.length }];
    })
    .sort((a, b) => b.length - a.length);
  return drive === undefined ? null : { path: drive.path, target: drive.target };
}

export function seenFrom(device: string | null, home: FolderHome, networks: Networks): string | null {
  if (device === home.device) return home.path;
  const shared = sharedPathOf(home.path, home.device === null ? networks.own : (networks.pcs.find((pc) => pc.device === home.device)?.network ?? null));
  return shared === null || device !== null ? shared : (onDrive(shared, networks)?.path ?? shared);
}

export const withPlaces = (projects: readonly OwnProject[], networks: Networks): OwnProject[] =>
  projects.map((project) => {
    const { device, path } = homeOf(project.path, networks);
    return device === null ? project : { ...project, on: { device, path } };
  });
