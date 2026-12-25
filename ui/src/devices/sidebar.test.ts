import { expect, test } from 'vitest';
import type { DevicesView, DeviceView, PeerSession } from '@harness/protocol/devices';
import { continueSessions } from '../ContinueList.tsx';
import { peerItems } from './peerMenu.ts';
import { homesOf, peerPart, peerProjects, type RowDevice } from './sidebar.ts';
import type { DevicesState } from './state.ts';
import { mergeBack } from './projectMenu.ts';

const laptop = '0b000000-0000-4000-8000-0000000000aa';
const game = 'github.com/demo/game';
const session = (sessionId: string, path: string, repo?: string): PeerSession => ({ sessionId, name: sessionId, project: { path, name: path.split('\\').at(-1) ?? '', ...(repo === undefined ? {} : { repo }) }, folder: path, created: 1, lastActivity: 5, origin: 'cli', length: 1 });

const state = (sessions: PeerSession[]): DevicesState => ({
  view: { self: { deviceId: 'desk', name: 'desk-pc', icon: 'tower', color: '#5b8def', kind: 'pc', origin: null }, devices: [{ deviceId: laptop, name: 'travel-laptop', icon: 'laptop', color: '#5b8def', kind: 'pc', state: 'trusted', online: true } as DeviceView] } as DevicesView,
  peers: { [laptop]: { type: 'peer-sessions', device: laptop, online: true, sessions, states: {} } },
  remote: null,
});

test('a PC whose build has no Mute for a Session does not promise it: the item is off and says why', () => {
  const mute = (version: string): string | undefined => {
    const devices = state([session('s1', 'D:\\code\\game')]);
    const view = { ...devices.view, devices: devices.view?.devices.map((device) => ({ ...device, version })) } as DevicesView;
    const device = peerPart({ ...devices, view }, 'all').devices?.of(`peer:${laptop}:s1`) as RowDevice;
    return peerItems([{ id: 'mute', label: 'Mute notifications', run: () => null }], device)[0]?.off;
  };
  expect([mute('0.11.2'), mute('0.12.0'), mute('1.0.0')]).toEqual(['travel-laptop runs an older Harness. Update it there.', undefined, undefined]);
});

test('a joined Session sits in the Project of this PC and keeps the folder of its own PC for each action there', () => {
  const devices = state([session('s1', 'D:\\code\\game', game), session('s2', 'D:\\code\\notes')]);
  const own = [{ path: 'C:\\work\\demo-game', name: 'demo-game', repo: game, newest: 1 }];
  const homes = homesOf(peerProjects(devices), own, [], new Map());
  const part = peerPart(devices, 'all', homes);
  expect(part.sessions.map((item) => [item.project?.path, item.project?.name, item.folder])).toEqual([
    ['C:\\work\\demo-game', 'demo-game', 'D:\\code\\game'],
    ['D:\\code\\notes', 'notes', 'D:\\code\\notes'],
  ]);
  expect(part.devices?.placeOf(`peer:${laptop}:s1`)).toMatchObject({ path: 'D:\\code\\game', device: { name: 'travel-laptop' } });
  expect(part.devices?.places('C:\\work\\demo-game').map((place) => place.path)).toEqual(['D:\\code\\game']);
  expect([part.devices?.away('C:\\work\\demo-game'), part.devices?.away('D:\\code\\notes')]).toEqual([false, true]);
  expect(homesOf(peerProjects(devices), own, [], homes)).toBe(homes);
  expect(peerPart(devices, 'this', homes).sessions).toEqual([]);

  const joins = [{ device: laptop, project: 'd:\\code\\game', joined: null }];
  const split = peerPart(devices, 'all', homesOf(peerProjects(devices), own, joins, homes));
  const places = split.devices?.places(`split:${laptop}:D:\\code\\game`) ?? [];
  expect(places.map((place) => place.path)).toEqual(['D:\\code\\game']);
  expect(mergeBack(places, own, peerProjects(devices), joins, () => null)).toEqual({ name: 'demo-game', back: places });
  expect(mergeBack(split.devices?.places('D:\\code\\notes') ?? [], own, peerProjects(devices), joins, () => null)).toBeNull();
});

test('the Continue list of a Project has the Sessions of its joined Project on another PC, and not those of a split Project with the same path', () => {
  const devices = state([session('s1', 'D:\\code\\game', game), session('s2', 'C:\\work\\demo-game')]);
  const own = [{ path: 'C:\\work\\demo-game', name: 'demo-game', repo: game, newest: 1 }];
  const listed = (joins: Parameters<typeof homesOf>[2]): string[] => continueSessions(peerPart(devices, 'all', homesOf(peerProjects(devices), own, joins, new Map())).sessions, 'C:\\work\\demo-game', { sessions: {}, projects: {} }).map((item) => item.sessionId.slice(-2));
  expect(listed([{ device: laptop, project: 'D:\\code\\game', joined: 'C:\\work\\demo-game' }]).sort()).toEqual(['s1', 's2']);
  expect(listed([{ device: laptop, project: 'C:\\work\\demo-game', joined: null }, { device: laptop, project: 'D:\\code\\game', joined: 'C:\\work\\demo-game' }])).toEqual(['s1']);
});
