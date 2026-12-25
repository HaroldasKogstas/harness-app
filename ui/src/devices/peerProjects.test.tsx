import type { ReactNode } from 'react';
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { peerProjectKey, type ProjectHome } from '@harness/protocol/project-join';
import { DevicesProvider, usePeerProjects } from './DeviceMark.tsx';
import type { DevicesState } from './state.ts';

afterEach(cleanup);

const laptop = '0b000000-0000-4000-8000-0000000000aa';

const session = (path: string, name: string) => ({ project: { path, name } });

test('the Projects of another PC have the name and the path of the joined Project, with the count of their Sessions', () => {
  const sessions = [session('D:\\work\\motor', 'motor'), session('D:\\work\\motor', 'motor'), session('D:\\old\\motor', 'motor'), session('D:\\work\\demo-game', 'demo-game'), session('C:\\scratch', '')];
  const peers = { [laptop]: { online: true, states: {}, sessions } } as unknown as DevicesState['peers'];
  const joined: ProjectHome = { path: 'C:\\work\\motor', name: 'motor', own: true };
  const homes = new Map([
    [peerProjectKey(laptop, 'D:\\work\\motor'), joined],
    [peerProjectKey(laptop, 'D:\\old\\motor'), joined],
  ]);
  const { result } = renderHook(() => usePeerProjects(), { wrapper: ({ children }: { children: ReactNode }) => <DevicesProvider view={null} peers={peers} homes={homes}>{children}</DevicesProvider> });
  expect(result.current.list(laptop)).toEqual([
    { path: 'C:\\work\\motor', name: 'motor', sessions: 3 },
    { path: 'D:\\work\\demo-game', name: 'demo-game', sessions: 1 },
    { path: '', name: 'No Project', sessions: 1 },
  ]);
  expect(result.current.list('0b000000-0000-4000-8000-0000000000bb')).toEqual([]);
});
