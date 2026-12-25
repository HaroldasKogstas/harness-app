import { expect, test } from 'vitest';
import type { ClientMessage } from '@harness/protocol';
import { createLateMessages, lateMs } from './lateMessages.ts';

test('while the engine server restarts, clicks and letters for a Terminal wait in their order, a Prompt does not wait here, and what is older than the limit goes away, but not a step that the window shows already', () => {
  let at = 0;
  const late = createLateMessages(() => at);
  const open: ClientMessage = { type: 'open-session', sessionId: 's1' };
  const typed: ClientMessage[] = ['d', 'i', 'r'].map((data) => ({ type: 'terminal-input', id: 't1', data }));

  expect([open, ...typed].map((message) => late.add(message))).toEqual([true, true, true, true]);
  expect(late.add({ type: 'send-prompt', tab: 't1', draft: { parts: [], cursor: 0 } })).toBe(false);
  expect(late.add({ type: 'terminal-ack', id: 't1', bytes: 4 })).toBe(false);
  expect(late.take()).toEqual([open, ...typed]);
  expect(late.take()).toEqual([]);

  late.add({ type: 'history', to: 'back' });
  late.add(open);
  at = lateMs + 1;
  late.add({ type: 'tab-reopen-last' });
  expect(late.list()).toHaveLength(3);
  expect(late.take()).toEqual([open, { type: 'tab-reopen-last' }]);
});

test('a Delete that you confirmed and a Save of the Project settings wait for the engine server too', () => {
  const late = createLateMessages(() => 0);
  const waits: ClientMessage[] = [
    { type: 'delete-run', id: 1, sessionIds: ['s1'] },
    { type: 'project-settings-save', project: 'C:\\work\\demo', settings: { startCommand: 'start-demo', startOnResume: false, defaultModel: null, defaultEffort: null, defaultPermissionMode: null } },
  ];

  expect(waits.map((message) => late.add(message))).toEqual([true, true]);
  expect(late.take()).toEqual(waits);
});
