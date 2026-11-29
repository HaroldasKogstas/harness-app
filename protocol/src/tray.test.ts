import { expect, test } from 'vitest';
import { taskbarBadge, trayDot, trayTooltip } from './tray.ts';

test('the tooltip gives the counts, and the dot is orange while a Session needs you, else a dot while one runs', () => {
  expect(trayTooltip({ running: 2, needs: 1, needing: [] })).toBe('Harness: 2 running, 1 needs you');
  expect(trayTooltip({ running: 0, needs: 3, needing: [] })).toBe('Harness: 3 need you');
  expect(trayTooltip({ running: 0, needs: 0, needing: [] })).toBe('Harness');
  expect([trayDot({ running: 2, needs: 1, needing: [] }), trayDot({ running: 1, needs: 0, needing: [] }), trayDot({ running: 0, needs: 0, needing: [] })]).toEqual(['needs', 'running', null]);
});

test('the taskbar bubble shows the unread count up to 9 and 9+ above, and a running Session puts no overlay on the taskbar button, because small taskbar buttons draw each overlay as a gray dot', () => {
  const state = { running: 1, needs: 1, needing: [] };
  expect(taskbarBadge({ ...state, unread: 1 })).toEqual({ kind: 'count', label: '1', description: '1 unread' });
  expect(taskbarBadge({ ...state, unread: 9 })).toEqual({ kind: 'count', label: '9', description: '9 unread' });
  expect(taskbarBadge({ ...state, unread: 10 })).toEqual({ kind: 'count', label: '9+', description: '10 unread' });
  expect(taskbarBadge({ ...state, unread: 0 })).toBeNull();
  expect(taskbarBadge({ running: 0, needs: 2, needing: [], unread: 0 })).toBeNull();
  expect(taskbarBadge({ running: 0, needs: 0, needing: [] })).toBeNull();
});
