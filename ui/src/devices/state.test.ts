import { expect, test } from 'vitest';
import { sharesFor, type DevicesView, type DeviceView, type RemoteWindowView } from '@harness/protocol/devices';
import { seenPcs, type DevicesState } from './state.ts';

const laptop = '0b000000-0000-4000-8000-0000000000aa';
const tower = '0b000000-0000-4000-8000-0000000000bb';
const phone = '0b000000-0000-4000-8000-0000000000cc';

const device = (deviceId: string, name: string, change: Partial<DeviceView> = {}): DeviceView => ({ deviceId, name, icon: 'laptop', color: '#5b8def', kind: 'pc', state: 'trusted', online: true, ...change }) as DeviceView;

const list = (deviceId: string) => ({ [deviceId]: { type: 'peer-sessions' as const, device: deviceId, online: true, sessions: [], states: {} } });

const self = { deviceId: '0b000000-0000-4000-8000-0000000000dd', name: 'desk-pc', icon: 'tower', color: '#5b8def', kind: 'pc' as const };

const windowOf = (change: Partial<RemoteWindowView>): RemoteWindowView => ({ device: self, viewer: phone, via: null, shares: sharesFor('phone', {}, null), ...change });

const state = (remote: RemoteWindowView | null, link: 'on' | 'off' = 'on'): DevicesState => ({
  view: { self: { ...self, origin: null }, link: { state: link }, devices: [device(laptop, 'travel-laptop'), device(tower, 'old-tower', { online: false }), device('new', 'new-pc', { state: 'pending' }), device(phone, 'pocket-phone', { kind: 'phone' })] } as unknown as DevicesView,
  peers: list(laptop),
  remote,
});

const names = (given: DevicesState): string[] => seenPcs(given).map((pc) => pc.name);

test('the pages of a PC show each trusted PC, the pages of a phone show the PCs that share with the phone, and the window of another PC shows only its home PC', () => {
  expect(names(state(null))).toEqual(['travel-laptop', 'old-tower']);
  expect(names(state(null, 'off'))).toEqual([]);
  expect(names(state(windowOf({ phone: true })))).toEqual(['travel-laptop']);
  expect(names(state(windowOf({ phone: true, via: laptop })))).toEqual([]);
  expect(names(state(windowOf({ viewer: tower })))).toEqual([]);
});
