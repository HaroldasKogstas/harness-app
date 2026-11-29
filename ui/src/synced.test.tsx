import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { useSyncedState } from './synced.ts';

afterEach(cleanup);

function harness() {
  const sent: string[] = [];
  let change: (next: string) => void = () => {};
  let shown = '';
  function Probe({ state }: { state: string }) {
    const [local, set] = useSyncedState(state, (next) => sent.push(next));
    change = set;
    shown = local;
    return null;
  }
  const view = render(<Probe state="alpha" />);
  return { sent, change: (next: string) => act(() => change(next)), shown: () => shown, server: (state: string) => view.rerender(<Probe state={state} />) };
}

test('late echoes of older changes and an older server state do not undo the newer local change', () => {
  const probe = harness();
  probe.change('beta');
  probe.change('beta+name');
  probe.server('alpha');
  probe.server('beta');
  expect(probe.shown()).toBe('beta+name');
  probe.server('beta+name');
  expect(probe.shown()).toBe('beta+name');
  expect(probe.sent).toEqual(['beta', 'beta+name']);
});

test('a new server state with no change in flight, such as Back, comes in', () => {
  const probe = harness();
  probe.change('beta');
  probe.server('beta');
  probe.server('gamma');
  expect(probe.shown()).toBe('gamma');
});
