import { expect, test } from 'vitest';
import { emptyNewSession, stateThere, type NewSessionState } from '@harness/protocol/launch';
import { peerProjectKey, type ProjectHome } from '@harness/protocol/project-join';
import { formFolder, formPlaces, movedTo, pastePlaces, pathPlaces, placedAt, readyForm, rowsOnlyOn, withPlace } from './formPlaces.ts';
import type { PeerPlace, RowDevice, SidebarDevices } from './sidebar.ts';

const desk: RowDevice = { id: 'aaaaaaaa-0000-4000-8000-000000000001', name: 'desk-pc', icon: 'tower', color: '#5b8def', kind: 'pc', online: true, self: true };
const laptop: RowDevice = { ...desk, id: 'bbbbbbbb-0000-4000-8000-000000000002', name: 'travel-laptop', icon: 'laptop', self: false };
const server: RowDevice = { ...laptop, id: 'cccccccc-0000-4000-8000-000000000003', name: 'old-server', online: false };
const at = (device: RowDevice, path: string, newest: number, gone = false): PeerPlace => ({ device, path, name: path.split('\\').at(-1) ?? path, newest, gone });

const placed: Record<string, PeerPlace[]> = {
  'C:\\work\\game': [at(laptop, 'D:\\code\\game', 40), at(server, 'E:\\game', 5)],
  'C:\\work\\art': [at(laptop, 'D:\\code\\art', 10)],
  'D:\\code\\notes': [at(laptop, 'D:\\code\\notes', 70)],
  'D:\\code\\old': [at(laptop, 'D:\\code\\old', 99, true)],
};
const devices: SidebarDevices = { self: desk, others: [laptop, server], of: () => null, placeOf: () => null, places: (project) => placed[project] ?? [], away: () => false };
const homes = new Map(Object.entries(placed).flatMap(([home, places]) => places.map((place): [string, ProjectHome] => [peerProjectKey(place.device.id, place.path), { path: home, name: place.name, own: home.startsWith('C:') }])));
const projects = ['C:\\work\\site', 'C:\\work\\game', 'C:\\work\\art'].map((path) => ({ path, name: path.split('\\').at(-1) ?? path }));
const own = projects.map((project, index) => ({ ...project, newest: 80 - index }));
const places = formPlaces(projects, own, homes, devices)!;
const form = (state: Partial<NewSessionState>): NewSessionState => ({ ...emptyNewSession, ...state });

test('a form that moves to another PC keeps its Project there, and the way back gives the old folder, its worktree, and its extra folders', () => {
  const here = form({ folder: 'C:\\work\\game', worktreeFolder: 'C:\\work\\game-fix', extraFolders: ['C:\\work\\art', 'C:\\work\\site'], name: 'Map', effort: 'max' });
  const there = movedTo(here, laptop, places);
  expect(there.away).toEqual({ device: laptop.id, folder: 'D:\\code\\game', worktreeFolder: null, extraFolders: ['D:\\code\\art'] });
  expect([there.name, there.effort, formFolder(there)]).toEqual(['Map', 'max', `peer:${laptop.id}:D:\\code\\game`]);
  expect(movedTo(there, desk, places)).toEqual({ ...here, moved: { to: 'C:\\work\\game', left: there.away } });
  expect(movedTo(there, server, places).away?.folder).toBe('E:\\game');
});

test('a Project that the other PC does not have gives the Project that was used last there, never a folder that is gone', () => {
  const there = movedTo(form({ folder: 'C:\\work\\site' }), laptop, places);
  expect(there.away?.folder).toBe('D:\\code\\notes');
  expect(movedTo(there, desk, places).folder).toBe('C:\\work\\site');
  expect(movedTo(form({ folder: 'X:\\not\\known' }), laptop, places).away?.folder).toBe('D:\\code\\notes');
});

test('a click on another PC and back gives the form as it was, also for a picked folder that is no Project, with its worktree and its extra folders', () => {
  const local = form({ folder: 'C:\\work\\fresh', worktreeFolder: 'C:\\work\\fresh-fix' });
  const newest = formPlaces(projects, own, homes, { ...devices, places: (project) => devices.places(project).map((place) => (place.path === 'D:\\code\\game' ? { ...place, newest: 999 } : place)) })!;
  const away = movedTo(local, laptop, newest);
  expect(away.away?.folder).toBe('D:\\code\\game');
  expect(movedTo(away, desk, newest)).toMatchObject({ folder: 'C:\\work\\fresh', worktreeFolder: 'C:\\work\\fresh-fix' });
  const fresh = { device: laptop.id, folder: 'D:\\code\\fresh', worktreeFolder: 'D:\\code\\fresh-fix', extraFolders: ['D:\\tools'] };
  const back = movedTo(form({ folder: 'C:\\work\\game', away: fresh }), desk, places);
  expect([back.folder, back.away]).toEqual(['C:\\work\\game', undefined]);
  expect(movedTo(back, laptop, places).away).toEqual(fresh);
  expect(movedTo({ ...back, extraFolders: ['C:\\work\\art'] }, laptop, places).away?.extraFolders).toEqual(['D:\\tools', 'D:\\code\\art']);
  expect(movedTo(movedTo(movedTo(back, laptop, places), server, places), laptop, places).away).toEqual(fresh);
});

test('a pick after the way back counts: the same Project on the other PC, and with no such Project the folder that the form left there', () => {
  const fresh = { device: laptop.id, folder: 'D:\\code\\fresh', worktreeFolder: null, extraFolders: [] };
  const back = movedTo(form({ folder: 'C:\\work\\site', away: fresh }), desk, places);
  expect(movedTo({ ...back, folder: 'C:\\work\\art' }, laptop, places).away).toEqual({ ...fresh, folder: 'D:\\code\\art' });
  expect(movedTo({ ...back, folder: 'C:\\work\\other' }, laptop, places).away).toEqual(fresh);
  expect(stateThere(movedTo(back, laptop, places))).not.toHaveProperty('moved');
});

test('the list of a PC ends with the Projects that only the other PC has, and a pick there moves the form', () => {
  expect(rowsOnlyOn(places, laptop, desk).map((row) => row.name)).toEqual(['notes']);
  expect(rowsOnlyOn(places, desk, laptop).map((row) => row.name)).toEqual(['site']);
  const notes = rowsOnlyOn(places, laptop, desk)[0]!;
  const moved = placedAt(form({ folder: 'C:\\work\\site', worktreeFolder: 'C:\\work\\site-fix' }), notes);
  expect([moved.folder, moved.away?.folder]).toEqual(['C:\\work\\site', 'D:\\code\\notes']);
  expect(formPlaces(projects, own, homes, { ...devices, others: [] })?.devices.map((device) => device.name)).toEqual(['desk-pc']);
  expect(formPlaces(projects, own, homes, undefined)).toBeUndefined();
  expect(formPlaces(projects, own, homes, devices, laptop.id)?.devices.map((device) => device.name)).toEqual(['desk-pc', 'old-server']);
});

test('the paths of a Prompt move between two folders only when both are the same Project, and a pasted path comes from the folder of that Project on this PC', () => {
  const here = form({ folder: 'C:\\work\\game' });
  const there = movedTo(here, laptop, places);
  expect(pathPlaces(here, there, places)).toEqual({ from: { device: null, folder: 'C:\\work\\game' }, to: { device: laptop.id, folder: 'D:\\code\\game' } });
  expect(pathPlaces(there, here, places)).toEqual({ from: { device: laptop.id, folder: 'D:\\code\\game' }, to: { device: null, folder: 'C:\\work\\game' } });
  expect(pathPlaces(form({ folder: 'C:\\work\\site' }), there, places)).toEqual({ from: { device: null, folder: null }, to: { device: laptop.id, folder: null } });
  expect(pastePlaces(there, places)).toEqual({ from: { device: null, folder: 'C:\\work\\game' }, to: { device: laptop.id, folder: 'D:\\code\\game' } });
  expect(pastePlaces(form({ away: { device: laptop.id, folder: 'D:\\code\\notes', worktreeFolder: null, extraFolders: [] } }), places)).toEqual({ from: { device: null, folder: null }, to: { device: laptop.id, folder: null } });
});

test('a form with no Folder takes the last used one of its PC, and a form of a PC that is not paired now comes back to this PC', () => {
  const away = (device: string, folder: string | null): NewSessionState => form({ folder: 'C:\\work\\site', away: { device, folder, worktreeFolder: null, extraFolders: [] } });
  expect(withPlace(form({}), projects, places).folder).toBe('C:\\work\\site');
  expect(withPlace(away(laptop.id, null), projects, places).away?.folder).toBe('D:\\code\\notes');
  expect(withPlace(away('dddddddd-0000-4000-8000-000000000004', 'D:\\x'), projects, places)).toEqual(form({ folder: 'C:\\work\\site' }));
  expect(withPlace(away(laptop.id, 'D:\\code\\game'), projects, undefined).away?.folder).toBe('D:\\code\\game');
});

test('a form that goes to another PC takes the defaults that its chips show, and asks for no worktree in a folder with no git repo', () => {
  const away = form({ worktree: true, away: { device: laptop.id, folder: 'D:\\code\\notes', worktreeFolder: null, extraFolders: [] } });
  const shown = { model: 'claude-opus-5-5', effort: 'high', permissionMode: 'auto' };
  const ready = readyForm(away, shown, false);
  expect([ready.worktree, ready.held]).toEqual([false, { ...shown, folder: `${laptop.id}:D:\\code\\notes` }]);
  expect(readyForm(ready, { ...shown, effort: 'low' }, null)).toEqual(ready);
  expect(stateThere(ready)).toMatchObject({ folder: 'D:\\code\\notes', held: { ...shown, folder: 'D:\\code\\notes' } });
  expect(stateThere(ready).away).toBeUndefined();
});

test('a Project of this PC in a folder of another PC stands in the list of that PC, one time, and this PC never picks it by itself', () => {
  const mapped = { path: 'Q:\\new', name: 'new', newest: 100, on: { device: laptop.id, path: 'D:\\new' } };
  const twice = { path: 'Q:\\code\\game', name: 'game', newest: 90, on: { device: laptop.id, path: 'd:\\code\\GAME' } };
  const all = formPlaces([mapped, twice, ...projects], [mapped, twice, ...own], homes, devices)!;
  expect(all.rows.filter((row) => row.device === laptop).map((row) => [row.key, row.home])).toEqual([
    [`peer:${laptop.id}:D:\\new`, 'Q:\\new'],
    [`peer:${laptop.id}:D:\\code\\notes`, 'D:\\code\\notes'],
    [`peer:${laptop.id}:D:\\code\\game`, 'C:\\work\\game'],
    [`peer:${laptop.id}:D:\\code\\art`, 'C:\\work\\art'],
  ]);
  expect(withPlace(form({}), [mapped, ...projects], all).folder).toBe('C:\\work\\site');
  expect(formPlaces([mapped], [mapped], homes, devices, laptop.id)?.rows[0]).toMatchObject({ key: 'Q:\\new', device: desk });
});
