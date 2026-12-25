import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import './index.css';
import type { ClientMessage } from '@harness/protocol';
import { defineUi, z } from '@harness/extension-api';
import { createExtensionLink, loadExtensions, noSettings, StatusLine, type UiExtensionEntry } from './extensions.tsx';

afterEach(cleanup);

test('the low status line of a new Session comes in one step when its missing part is there, waits a short time only for a part that never comes, and does not wait for a Session that it showed before', async () => {
  await page.viewport(1200, 300);
  const sent: ClientMessage[] = [];
  const link = createExtensionLink((message) => void sent.push(message));
  const deliver = (data: string, sessionId: string, value: number | null): void => {
    const asked = sent.filter((message) => message.type === 'ext-watch').filter((message) => message.data === data && message.sessionId === sessionId);
    act(() => asked.forEach((message) => link.receive({ type: 'ext-data', watch: message.watch, value })));
  };
  const counter: UiExtensionEntry = {
    name: 'counter',
    load: async () => ({
      default: defineUi({ data: { one: { scope: 'session', schema: z.number().nullable() }, two: { scope: 'session', schema: z.number().nullable() } } }, (api) => ({
        modules: (['one', 'two'] as const).map((id) => ({
          id,
          place: 'status-line' as const,
          title: id,
          component: ({ sessionId }) => {
            const value = api.useData(id, sessionId);
            return <p data-none={value == null ? '' : undefined}>{`${id} ${value ?? '—'}`}</p>;
          },
        })),
      })),
    }),
  };
  const extensions = await loadExtensions([counter], { off: [], link, openPage: () => {}, openSession: () => {}, openSessionMenu: () => {}, openNewSessionPage: () => {}, fork: () => {}, notice: () => {}, settings: noSettings, openSettings: () => {}, runDialog: () => {}, showRail: () => {}, openPath: () => {}, showInExplorer: () => {}, renameSession: async () => null, attachMention: () => {}, openPathMenu: () => {}, report: () => {} });
  const line = (sessionId: string | null) => (
    <div className="status-low" style={{ width: 800 }}>
      <StatusLine extensions={extensions} layout={['counter.one', 'counter.two']} sessionId={sessionId} low={{ open: false, onOpen: () => {}, onKeepRows: () => {} }} />
    </div>
  );
  const seen = (): string => getComputedStyle(screen.getByText(/^one/)).visibility;
  const { rerender } = render(line(null));

  rerender(line('a'));
  deliver('one', 'a', 3);
  deliver('two', 'a', null);
  expect([screen.getByText('one 3') !== null, seen()]).toEqual([true, 'hidden']);
  deliver('two', 'a', 4);
  await vi.waitFor(() => expect(seen()).toBe('visible'), { timeout: 300 });

  rerender(line(null));
  rerender(line('b'));
  const at = performance.now();
  deliver('one', 'b', 5);
  deliver('two', 'b', null);
  expect(seen()).toBe('hidden');
  await vi.waitFor(() => expect(seen()).toBe('visible'), { timeout: 2000 });
  expect(performance.now() - at).toBeGreaterThan(400);

  rerender(line(null));
  rerender(line('b'));
  deliver('one', 'b', 5);
  deliver('two', 'b', null);
  expect([screen.getByText('one 5') !== null, seen()]).toEqual([true, 'visible']);
});
