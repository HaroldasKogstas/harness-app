import { expect, test, vi } from 'vitest';
import type { DeviceSummary } from '@harness/protocol/devices';
import type { HostAnswer, HostAsk } from '@harness/protocol/remote-frame';
import type { PeerData, PeerUpdate } from '../devices/peerData.ts';
import type { DevicesState } from '../devices/state.ts';
import { createRelay, givenPc, withHostPc, type HostNumbers, type HostSide } from './hostNumbers.ts';

const desk: DeviceSummary = { deviceId: '0b000000-0000-4000-8000-0000000000dd', name: 'desk-pc', icon: 'tower', color: '#5b8def', kind: 'pc' };

const laptop = '0b000000-0000-4000-8000-0000000000aa';

test('the window gives its numbers only to a Device that has the statistics share', () => {
  const state = (stats: boolean, phone?: boolean) => ({ view: { self: { ...desk, origin: 'https://desk-pc.demo-net.ts.net' }, devices: [{ deviceId: laptop, shares: { stats } }] }, remote: phone === undefined ? null : { shares: { stats: phone } } }) as unknown as DevicesState;
  expect(givenPc(state(true), laptop)).toEqual(desk);
  expect(givenPc(state(false), laptop)).toBeNull();
  expect(givenPc(state(true), 'other')).toBeNull();
  expect(givenPc({ view: null, remote: null }, laptop)).toBeNull();
  expect(givenPc(state(true, true), laptop)).toEqual(desk);
  expect(givenPc(state(true, false), laptop)).toBeNull();
});

test('the relay gives a frame the numbers of the PC and refuses each other data and action, and it is silent after its stop', async () => {
  const seen: Array<(update: PeerUpdate) => void> = [];
  const stop = vi.fn();
  const watch = vi.fn<HostNumbers['link']['watch']>((_extension, _data, _key, listener) => {
    seen.push(listener);
    return stop;
  });
  const call = vi.fn(async () => 'history');
  const posts: HostAnswer[] = [];
  const relay = createRelay({ watch, call }, (answer) => posts.push(answer));
  const asks: HostAsk[] = [
    { type: 'ext-watch', watch: 1, extension: 'system-monitor', data: 'state', sessionId: 'live' },
    { type: 'ext-watch', watch: 2, extension: 'session-rail', data: 'outputs', sessionId: 's1' },
    { type: 'ext-watch', watch: 3, extension: 'pulse-line', data: 'pulse', sessionId: 's1' },
    { type: 'ext-call', call: 4, extension: 'system-monitor', action: 'history', input: {} },
    { type: 'ext-call', call: 5, extension: 'storage', action: 'run', input: {} },
  ];
  for (const ask of asks) relay.take(ask);
  await Promise.resolve();
  expect(watch.mock.calls.map(([extension, data, key]) => [extension, data, key])).toEqual([['system-monitor', 'state', 'live']]);
  expect(call).toHaveBeenCalledTimes(1);
  seen[0]?.({ value: 12 });
  expect(posts).toMatchObject([{ watch: 2, error: expect.any(String) }, { watch: 3, error: expect.any(String) }, { call: 5, error: expect.any(String) }, { call: 4, output: 'history' }, { watch: 1, value: 12 }]);

  relay.take({ type: 'ext-call', call: 6, extension: 'system-monitor', action: 'history', input: {} });
  relay.stop();
  await Promise.resolve();
  expect(stop).toHaveBeenCalledTimes(1);
  expect(posts).toHaveLength(5);
});

test('in a frame the numbers of the host PC come from the host window, and each other PC keeps its way', () => {
  let tellPc: (pc: DeviceSummary | null) => void = () => {};
  let tellNumbers: (answer: HostAnswer) => void = () => {};
  const asked: HostAsk[] = [];
  const frame: HostSide = { onPc: (listener) => (tellPc = listener), onNumbers: (listener) => (tellNumbers = listener), askNumbers: (ask) => asked.push(ask) };
  const peers = { call: vi.fn(async () => 'peer'), watch: vi.fn(() => () => {}), receive: vi.fn(), resync: vi.fn(), lost: vi.fn() } satisfies PeerData;
  const told: Array<string | null> = [];
  const data = withHostPc(peers, frame, (pc) => told.push(pc?.name ?? null));
  const updates: PeerUpdate[] = [];

  tellPc(desk);
  data.watch(desk.deviceId, 'system-monitor', 'state', 'live', (update) => updates.push(update));
  data.watch(laptop, 'system-monitor', 'state', 'live', () => {});
  expect(peers.watch).toHaveBeenCalledTimes(1);
  expect(asked).toMatchObject([{ type: 'ext-watch', extension: 'system-monitor', data: 'state', sessionId: 'live' }]);
  const { watch } = asked[0] as Extract<HostAsk, { type: 'ext-watch' }>;
  tellNumbers({ type: 'ext-data', watch, value: 12 });
  expect(updates).toEqual([{ value: 12 }]);

  tellPc(desk);
  expect(asked).toHaveLength(2);
  tellPc(null);
  tellNumbers({ type: 'ext-data', watch, value: 13 });
  expect(updates).toHaveLength(1);
  expect(told).toEqual(['desk-pc', 'desk-pc', null]);
});
