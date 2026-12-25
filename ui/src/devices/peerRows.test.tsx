import { act, renderHook } from '@testing-library/react';
import { expect, test } from 'vitest';
import type { PeerSession } from '@harness/protocol/devices';
import { useDevices } from './state.ts';

const laptop = '0b000000-0000-4000-8000-0000000000aa';

const row = (sessionId: string, name: string, length: number): PeerSession => ({ sessionId, name, folder: 'C:\\work\\demo', project: { path: 'C:\\work\\demo', name: 'demo' }, origin: 'harness', created: 1, lastActivity: 5, length }) as PeerSession;

test('a changed row of another PC takes the place of the old row, and each other row stays as it is', () => {
  const { result } = renderHook(() => useDevices(() => {}));
  const rows = () => result.current.state.peers[laptop]?.sessions ?? [];
  act(() => result.current.receive({ type: 'peer-sessions', device: laptop, online: true, sessions: [row('a', 'Fix the build', 3), row('b', 'Add the tests', 3)], states: {} }));
  const first = rows()[0];
  act(() => result.current.receive({ type: 'peer-states', device: laptop, online: true, states: {}, activity: { b: 9 }, rows: [row('b', 'Add the tests', 40), row('c', 'Not in the list', 1)] }));

  expect(rows().map(({ name, length, lastActivity }) => [name, length, lastActivity])).toEqual([['Fix the build', 3, 5], ['Add the tests', 40, 9]]);
  expect(rows()[0]).toBe(first);
});
