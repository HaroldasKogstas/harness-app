import type { ClientMessage } from '@harness/protocol';
import { awayForm } from '@harness/protocol/launch';
import { folderKey, joinProjects, peerProjectKey, type OwnProject, type PeerProject, type ProjectJoin } from '@harness/protocol/project-join';
import type { MenuItem } from '../sessionMenu.ts';
import { offOf, type PeerPlace, type SidebarDevices } from './sidebar.ts';

export type MergePlan = { name: string; back: PeerPlace[] };

const same = (place: PeerPlace, join: ProjectJoin): boolean => join.device === place.device.id && folderKey(join.project) === folderKey(place.path);

export function mergeBack(places: readonly PeerPlace[], own: readonly OwnProject[], peers: readonly PeerProject[], joins: readonly ProjectJoin[], placeOf: (device: string, path: string) => PeerPlace | null): MergePlan | null {
  const place = places[0];
  if (place === undefined || !joins.some((join) => join.joined === null && same(place, join))) return null;
  const homes = joinProjects(own, peers, joins.filter((join) => join.joined !== null));
  const home = homes.get(peerProjectKey(place.device.id, place.path));
  if (home === undefined) return null;
  if (home.own) return { name: home.name, back: [place] };
  const mates = peers.flatMap((peer) => {
    const mate = homes.get(peerProjectKey(peer.device, peer.path))?.path === home.path ? placeOf(peer.device, peer.path) : null;
    return mate === null || (mate.device.id === place.device.id && folderKey(mate.path) === folderKey(place.path)) ? [] : [mate];
  });
  const mate = mates[0];
  return mate === undefined ? null : { name: `${mate.name} on ${mate.device.name}`, back: [place, ...mates] };
}

export function peerProjectItems(project: string, devices: SidebarDevices | undefined, plan: (places: readonly PeerPlace[]) => MergePlan | null, post: (message: ClientMessage) => void, merge: (project: string) => void): { start: MenuItem[]; join: MenuItem[] } {
  const places = devices?.places(project) ?? [];
  const away = devices?.away(project) === true;
  const count = (id: string): number => places.filter((place) => place.device.id === id).length;
  const back = away ? plan(places) : null;
  const set = (place: PeerPlace, to: 'rule' | 'alone'): void => post({ type: 'project-join', device: place.device.id, project: place.path, to });
  return {
    start: places.map((place, index) => ({
      id: `new-session-on.${index}`,
      label: `New Session on ${place.device.name}${count(place.device.id) > 1 ? ` in ${place.name}` : ''}`,
      ...(place.gone && place.device.online ? { off: `The folder is not on ${place.device.name}` } : offOf(place.device)),
      run: () => (post({ type: 'tab-page', page: { id: 'new-session', state: awayForm(place.device.id, place.path) } }), null),
    })),
    join: [
      ...(back === null ? [] : [{ id: 'merge-back', label: `Merge with ${back.name}`, run: () => (back.back.forEach((place) => set(place, 'rule')), null) }]),
      ...(away ? [{ id: 'merge-with', label: 'Merge with…', run: () => (merge(project), null) }] : []),
      ...(places.length > 0 && (!away || places.length > 1) ? [{ id: 'split-by-device', label: 'Split by Device', run: () => (places.forEach((place) => set(place, 'alone')), null) }] : []),
    ],
  };
}
