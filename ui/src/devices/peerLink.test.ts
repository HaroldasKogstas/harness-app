import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ExtensionLink } from '../extensions.tsx';
import type { PeerUpdate } from './peerData.ts';
import { withPeerData } from './peerLink.ts';

beforeEach(() => void vi.useFakeTimers());

afterEach(() => void vi.useRealTimers());

const key = 'peer:laptop:s1';

const setup = () => {
  const open = new Map<string, (update: PeerUpdate) => void>();
  const own = vi.fn(() => () => {});
  const link = withPeerData({ watch: own, peek: () => undefined } as unknown as ExtensionLink, {
    watch(device, extension, data, sessionId, listener) {
      const name = [device, extension, data, sessionId].join(' ');
      open.set(name, listener);
      return () => void open.delete(name);
    },
  });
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
