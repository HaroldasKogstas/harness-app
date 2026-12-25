import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { setDetailsCollapsed, useDetailsCollapsed } from './Details.tsx';
import type { GitUi } from './Page.tsx';

afterEach(cleanup);

test('a collapsed Details pane stays collapsed after a restart, until its button opens it', () => {
  const call = vi.fn(async () => ({}));
  const api = { call, useData: (name: string) => (name === 'layout' ? { panes: { 'details.hidden': 1 } } : undefined) } as unknown as GitUi;
  function Pane() {
    const shut = useDetailsCollapsed(api);
    return <button onClick={() => setDetailsCollapsed(api, !shut)}>{shut ? 'collapsed' : 'open'}</button>;
  }
  render(<Pane />);
  fireEvent.click(screen.getByText('collapsed'));
  expect(call).toHaveBeenLastCalledWith('setPane', { key: 'details.hidden', size: null });
  fireEvent.click(screen.getByText('open'));
  expect(call).toHaveBeenLastCalledWith('setPane', { key: 'details.hidden', size: 1 });
  expect(screen.getByText('collapsed')).toBeTruthy();
});
