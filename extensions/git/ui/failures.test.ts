import { expect, onTestFinished, test, vi } from 'vitest';
import type { GitUi } from './Page.tsx';
import { claimsFailures, failureShown, watchFailures } from './failures.ts';

test('the window whose call failed tells the other windows, so only that window shows the dialog, and a window with no Git page in view tells nobody', async () => {
  const other = new BroadcastChannel('harness-git-failures');
  const heard: unknown[] = [];
  other.onmessage = ({ data }) => heard.push(data);
  onTestFinished(() => other.close());
  let id = 0;
  const api = claimsFailures({ call: async () => ({ operation: { id: `op-${++id}`, state: id === 3 ? 'done' : 'failed' } }) } as unknown as GitUi);

  await api.call('push', {} as never);
  onTestFinished(watchFailures());
  await api.call('push', {} as never);
  await api.call('push', {} as never);
  await api.call('push', {} as never);
  await vi.waitFor(() => expect(heard).toEqual(['op-2', 'op-4']));
  expect(failureShown('op-2')).toBe(false);

  other.postMessage('op-of-another-window');
  await vi.waitFor(() => expect(failureShown('op-of-another-window')).toBe(true));
});
