import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { ClientMessage } from '@harness/protocol';
import { defineUi, z } from '@harness/extension-api';
import { createExtensionLink, loadExtensions, noSettings, StatusLine, type UiExtensionEntry } from '../extensions.tsx';
import { receiveRemote } from './access.ts';

vi.mock('../bridge.ts', async (importOriginal) => ({ ...(await importOriginal<typeof import('../bridge.ts')>()), remote: { view: 'page', page: 'git' } }));

afterEach(cleanup);

test('in a remote window, a share that is off shows one plain line in the place of the part, and each refusal text shows one time', async () => {
  const sent: ClientMessage[] = [];
  const live = createExtensionLink((message) => void sent.push(message));
  const counter: UiExtensionEntry = {
    name: 'counter',
    load: async () => ({
      default: defineUi({ data: { count: { scope: 'session', schema: z.number() } } }, (api) => ({
        modules: [{ id: 'count', place: 'status-line', title: 'Count', component: ({ sessionId }) => <span>{String(api.useData('count', sessionId))}</span> }],
      })),
    }),
  };
  const extensions = await loadExtensions([counter], { off: [], link: live, openPage: () => {}, openSession: () => {}, openSessionMenu: () => {}, openNewSessionPage: () => {}, fork: () => {}, notice: () => {}, settings: noSettings, openSettings: () => {}, runDialog: () => {}, showRail: () => {}, openPath: () => {}, showInExplorer: () => {}, renameSession: async () => null, attachMention: () => {}, openPathMenu: () => {}, report: () => {} });
  render(<StatusLine extensions={extensions} layout={['counter.count']} sessionId="a" />);
  const notices: string[] = [];
  const notice = (text: string): void => void notices.push(text);
  const git = 'desk-pc does not share Git with this Device.';
  const watch = sent.find((message) => message.type === 'ext-watch');
  act(() => {
    receiveRemote({ type: 'remote-refused', kind: 'ext-watch', share: 'git', text: git }, notice);
    receiveRemote({ type: 'remote-refused', kind: 'ext-call', share: 'git', text: git }, notice);
    live.receive({ type: 'ext-data', watch: watch?.type === 'ext-watch' ? watch.watch : -1, error: git });
  });
  expect(screen.getByText(git).className).toContain('text-muted');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(document.body.textContent).not.toContain('has an error');
  expect(notices).toEqual([]);
  const terminal = 'desk-pc does not share Terminal with this Device.';
  receiveRemote({ type: 'remote-refused', kind: 'terminal-new', share: 'terminal', text: terminal }, notice);
  receiveRemote({ type: 'remote-refused', kind: 'terminal-tab', share: 'terminal', text: terminal }, notice);
  receiveRemote({ type: 'remote-refused', kind: 'terminal-new', share: 'terminal', text: terminal }, notice);
  expect(notices).toEqual([terminal]);
  const files = 'desk-pc shares only the files of its Projects.';
  receiveRemote({ type: 'remote-refused', kind: 'path-kind', share: 'files', text: files }, notice);
  expect(notices).toEqual([terminal]);
  receiveRemote({ type: 'remote-refused', kind: 'attach-mention', share: 'files', text: files }, notice);
  expect(notices).toEqual([terminal, files]);
});
