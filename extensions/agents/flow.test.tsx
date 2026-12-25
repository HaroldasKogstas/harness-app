import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { UiApi } from '@harness/extension-api';
import { FlowView } from './flow.tsx';
import { RadarView } from './radar.tsx';
import type { FlowSession, shared } from './shared.ts';

afterEach(cleanup);

const api = { StartedMark: () => null, StateDot: () => null, usePhone: () => false, usePeerDevices: () => [], usePeerData: () => [], openSession: vi.fn() } as unknown as UiApi<typeof shared>;

const session: FlowSession = {
  sessionId: 's1',
  name: 'Session one',
  project: null,
  state: 'idle',
  agents: [{ id: 's1', parent: null, name: 'Session one', type: null, model: null, effort: null, state: 'idle', detail: null, now: null, tokens: null, uses: 0, calls: [], startedAt: 0 }],
  ticks: [],
};

test('the Flow stays when Windows switches its animations off and on', () => {
  vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} });
  let still = false;
  vi.stubGlobal('matchMedia', () => ({ matches: still, addEventListener: () => {}, removeEventListener: () => {} }));
  const view = render(<FlowView api={api} sessions={[session]} />);
  for (const next of [true, false]) {
    still = next;
    view.rerender(<FlowView api={api} sessions={[{ ...session }]} />);
    expect(screen.getByTestId('agents-canvas')).toBeTruthy();
  }
  vi.unstubAllGlobals();
});

test('the Flow canvas and the Radar view do not select text during a drag', () => {
  vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} });
  render(<FlowView api={api} sessions={[session]} />);
  expect(screen.getByTestId('agents-canvas').className).toContain('select-none');
  cleanup();
  const { container } = render(<RadarView api={api} blips={[]} />);
  expect((container.firstElementChild as HTMLElement).className).toContain('select-none');
  vi.unstubAllGlobals();
});
