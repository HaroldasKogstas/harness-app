import { expect, test } from 'vitest';
import type { Tab } from '@harness/protocol/tabs';
import { promptTabs } from './prompt-tabs.ts';

test('the Draft of a New Session page with no folder in its state takes the folder where its Session would start', () => {
  const open: Tab[] = [
    { id: 't1', sessionId: null, page: { id: 'new-session', state: { folder: 'C:\\work\\demo' } } },
    { id: 't2', sessionId: null, page: { id: 'new-session' } },
  ];
  const closed = [{ id: 't3', sessionId: null, page: { id: 'new-session', state: {} }, closedAt: 50 }];
  const found = promptTabs(
    {
      all: () => open,
      windows: () => [{ id: 'w1' }] as never,
      state: () => ({ closed }) as never,
      historyPages: () => [],
    },
    () => 'C:\\work\\demo-game',
  );
  expect(Object.fromEntries(found)).toEqual({
    t1: { open: true, folder: 'C:\\work\\demo', closedAt: null },
    t2: { open: true, folder: 'C:\\work\\demo-game', closedAt: null },
    t3: { open: false, folder: 'C:\\work\\demo-game', closedAt: 50 },
  });
});
