import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { z } from '@harness/extension-api';
import type { ClientMessage } from '@harness/protocol';
import { createPeerData, type PeerUpdate } from './peerData.ts';
import { checkedUpdate } from './peerHooks.tsx';

beforeEach(() => void vi.useFakeTimers());

afterEach(() => void vi.useRealTimers());

const setup = () => {
  const sent: Array<Extract<ClientMessage, { type: 'peer-send' }>['message']> = [];
  const data = createPeerData((message) => void (message.type === 'peer-send' && sent.push(message.message)), () => 'travel-laptop');
  const updates: PeerUpdate[] = [];
  const stop = data.watch('laptop', 'inbox', 'changes', undefined, (update) => updates.push(update));
  const answer = (value: unknown): void => data.receive({ type: 'peer-message', device: 'laptop', message: { type: 'ext-data', watch: 1, value } });
  const fail = (): void => data.receive({ type: 'peer-channel', device: 'laptop', state: 'failed', error: 'travel-laptop does not answer.' });
  return { sent, data, updates, stop, answer, fail };
};

test('a value of another version that does not fit the schema of this PC counts as an older Harness', () => {
  const schema = z.object({ rows: z.array(z.number()) });
  expect(checkedUpdate(schema, { value: { rows: [1], added: true } }, 'travel-laptop')).toEqual({ value: { rows: [1] } });
  const older = { error: 'travel-laptop runs an older Harness. Update it there.' };
  expect(checkedUpdate(schema, { value: { rows: 'one' } }, 'travel-laptop')).toEqual(older);
  expect(checkedUpdate(schema, { error: 'The Extension Inbox failed: It has no data view.' }, 'travel-laptop')).toEqual(older);
});

test('a break of up to 6 seconds keeps the value and asks again; a third failure gives the reason, and the watch goes on when the PC is back', () => {
  const { sent, updates, stop, answer, fail } = setup();
  const watch = { type: 'ext-watch', watch: 1, extension: 'inbox', data: 'changes', sessionId: undefined, patches: true };
  answer(4);
  fail();
  expect(updates).toEqual([{ value: 4 }]);
  expect(sent).toEqual([watch]);
  vi.advanceTimersByTime(2000);
  expect(sent).toEqual([watch, watch]);
  fail();
  expect(updates).toEqual([{ value: 4 }]);
  vi.advanceTimersByTime(4000);
  expect(sent).toHaveLength(3);
  fail();
  expect(updates.at(-1)).toEqual({ error: 'travel-laptop does not answer.' });
  vi.advanceTimersByTime(8000);
  expect(sent).toHaveLength(4);
  answer(5);
  expect(updates.at(-1)).toEqual({ value: 5 });
  stop();
});

test('a PC that shares its data again shows no error on the way: the reason stands until the new value is there', () => {
  const { data, updates, stop, answer, fail } = setup();
  data.receive({ type: 'peer-message', device: 'laptop', message: { type: 'ext-data', watch: 1, error: 'travel-laptop does not share Stats with this Device.' } });
  fail();
  vi.advanceTimersByTime(2000);
  answer(7);
  expect(updates).toEqual([{ error: 'travel-laptop does not share Stats with this Device.' }, { value: 7 }]);
  stop();
});

test('an update changes only a part of the last value, and one that does not fit asks for the whole value again', () => {
  const { sent, data, updates, stop, answer } = setup();
  const patch = (value: unknown): void => data.receive({ type: 'peer-message', device: 'laptop', message: { type: 'ext-data', watch: 1, patch: value } });
  answer([{ id: 1, name: 'Fix the build' }, { id: 2 }]);
  patch(['list', [[0, 1], { add: [{ id: 3 }] }], { 0: ['fields', { name: ['set', 'Test the jump'] }, []] }]);
  expect(updates.at(-1)).toEqual({ value: [{ id: 1, name: 'Test the jump' }, { id: 3 }] });
  patch(['list', [[0, 9]], {}]);
  expect(updates).toHaveLength(2);
  vi.advanceTimersByTime(2000);
  expect(sent).toHaveLength(2);
  stop();
});

test('a window that lost its engine server asks for each open watch again, and an ended watch asks nothing more', async () => {
  const { sent, data, stop, fail } = setup();
  data.resync();
  expect(sent).toHaveLength(2);
  fail();
  stop();
  await Promise.resolve();
  expect(sent.at(-1)).toEqual({ type: 'ext-unwatch', watch: 1 });
  vi.advanceTimersByTime(60_000);
  data.resync();
  expect(sent).toHaveLength(3);
});
