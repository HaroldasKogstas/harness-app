import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ClientMessage } from '@harness/protocol';
import { createExtensionLink, type ExtensionLink } from '../extensions.tsx';
import type { PeerUpdate } from './peerData.ts';
import { withPeerData } from './peerLink.ts';

beforeEach(() => void vi.useFakeTimers());

afterEach(() => void vi.useRealTimers());

const key = 'peer:laptop:s1';

const setup = (ahead = 0) => {
  const open = new Map<string, (update: PeerUpdate) => void>();
  const own = vi.fn(() => () => {});
  const link = withPeerData({ watch: own, peek: () => undefined } as unknown as ExtensionLink, {
    watch(device, extension, data, sessionId, listener) {
      const name = [device, extension, data, sessionId].join(' ');
      open.set(name, listener);
      return () => void open.delete(name);
    },
  }, () => ahead);
  const updates: PeerUpdate[] = [];
  const watch = (): (() => void) => link.watch('status-line', 'git', key, (update) => updates.push(update));
  return { link, own, open, updates, watch, name: 'laptop status-line git s1' };
};

test('a Module of a Session of another PC takes its values from that PC, and a Session of this PC and a Module with no Session stay here', () => {
  const { link, own, open, updates, watch, name } = setup();
  link.reach(['laptop']);
  watch();
  open.get(name)?.({ value: 4 });
  expect(updates).toEqual([{ value: 4 }]);
  expect(own).not.toHaveBeenCalled();
  link.watch('status-line', 'git', 's1', () => {});
  link.watch('status-line', 'memory', undefined, () => {});
  expect(own).toHaveBeenCalledTimes(2);
  expect([...open.keys()]).toEqual([name]);
});

test('while the other PC is off or slow, a Module shows its last value or no value, never an error, and it asks again when the PC is back', async () => {
  const { link, open, updates, watch, name } = setup();
  const stop = watch();
  expect(open.size).toBe(0);
  vi.advanceTimersByTime(1000);
  expect(updates).toEqual([{ value: null }]);
  link.reach(['laptop']);
  open.get(name)?.({ error: 'travel-laptop does not answer.' });
  expect(updates).toHaveLength(1);
  open.get(name)?.({ value: 4 });
  open.get(name)?.({ error: 'travel-laptop does not answer.' });
  expect(updates).toEqual([{ value: null }, { value: 4 }]);
  link.reach([]);
  expect(open.size).toBe(0);
  expect(link.peek?.('status-line', 'git', key)).toEqual({ value: 4 });
  stop();
  await Promise.resolve();
  link.reach(['laptop']);
  expect(open.size).toBe(0);
  expect(link.peek?.('status-line', 'git', key)).toEqual({ value: 4 });
});

test('a Module loses its last value at once when the other PC does not share the data any more, and it shows the value again when the share is back', () => {
  const { link, open, updates, watch, name } = setup();
  link.reach(['laptop']);
  watch();
  open.get(name)?.({ value: 4 });
  open.get(name)?.({ error: 'travel-laptop does not share Git with this Device.' });
  expect(updates).toEqual([{ value: 4 }, { value: null }]);
  expect(link.peek?.('status-line', 'git', key)).toEqual({ value: null });
  open.get(name)?.({ value: 5 });
  expect(updates.at(-1)).toEqual({ value: 5 });
});

test('the time of a value comes in the time of this PC, so the Session clock counts from now while the clock of the other PC is two hours behind', () => {
  const { link, open, updates, watch, name } = setup(-7_200_000);
  link.reach(['laptop']);
  watch();
  open.get(name)?.({ value: { workMs: 5000, running: true, at: 1_000_000 } });
  open.get(name)?.({ value: 4 });
  expect(updates).toEqual([{ value: { workMs: 5000, running: true, at: 8_200_000 } }, { value: 4 }]);
});

test('on the phone, a live value of the open Session stops when its last part rests, and its other values stay ready', async () => {
  const sent: ClientMessage[] = [];
  const link = withPeerData(createExtensionLink((message) => void sent.push(message)), { watch: () => () => {} }, () => 0);
  link.hold?.(['s1'], true);
  const stops = [link.watch('pulse-line', 'pulse', 's1', () => {}, true), link.watch('status-line', 'context', 's1', () => {})];
  for (const stop of stops) stop();
  await Promise.resolve();
  expect(sent.map((message) => [message.type, 'data' in message ? message.data : null])).toEqual([['ext-watch', 'pulse'], ['ext-watch', 'context'], ['ext-unwatch', null]]);
  expect(sent[2]).toEqual({ type: 'ext-unwatch', watch: 1 });
});
