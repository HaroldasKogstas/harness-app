import type { ReactNode } from 'react';
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { DevicesView } from '@harness/protocol/devices';
import type { SessionState } from '@harness/protocol/sessions';
import { DevicesProvider, usePeerCount } from './DeviceMark.tsx';
import type { DevicesState } from './state.ts';

afterEach(cleanup);

const laptop = '0b000000-0000-4000-8000-0000000000aa';

const view = { self: { deviceId: '0b000000-0000-4000-8000-0000000000dd', name: 'desk-pc', icon: 'tower', color: '#5b8def', kind: 'pc', origin: null }, link: { state: 'on' }, devices: [{ deviceId: laptop, name: 'travel-laptop', icon: 'laptop', color: '#3fb68b', kind: 'pc', state: 'trusted', online: true }] } as unknown as DevicesView;

const state = (unread: boolean): SessionState => ({ state: 'idle', needs: null, tasks: false, busy: false, turnEnd: 1, unread });

const peersOf = (states: Record<string, SessionState>): DevicesState['peers'] => ({ [laptop]: { online: true, states, sessions: [{ sessionId: 'b', marks: { muted: true } }] } }) as unknown as DevicesState['peers'];

test('the count of the other PCs goes through their Sessions only when one of them changed', () => {
  let peers = peersOf({ a: state(true), b: state(true), c: state(false) });
  const counts = vi.fn((item: SessionState) => item.unread === true);
  const { result, rerender } = renderHook(() => usePeerCount(counts), { wrapper: ({ children }: { children: ReactNode }) => <DevicesProvider view={view} peers={peers}>{children}</DevicesProvider> });
  expect(result.current).toBe(1);
  const calls = counts.mock.calls.length;
  rerender();
  rerender();
  expect(counts).toHaveBeenCalledTimes(calls);
  peers = peersOf({ a: state(true), b: state(true), c: state(true) });
  rerender();
  expect(result.current).toBe(2);
});
