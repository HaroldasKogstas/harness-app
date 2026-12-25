import { expect, test } from 'vitest';
import type { TabsState } from '@harness/protocol/tabs';
import { pageKept, placedIn, placingMessage, showsPlaced } from './placed.ts';

const tabs: TabsState = { active: 't1', closed: [], tabs: [{ id: 't1', sessionId: 's1', page: null }, { id: 't2', sessionId: 's2', page: { id: 'git.main' } }] };

test('a tapped Session shows in its own Tab or in the active one, before the PC answers', () => {
  expect(placedIn(tabs, { session: 's2' })).toEqual({ ...tabs, active: 't2', tabs: [tabs.tabs[0], { id: 't2', sessionId: 's2', page: null }] });
  expect(placedIn(tabs, { session: 's3' })).toEqual({ ...tabs, tabs: [{ id: 't1', sessionId: 's3', page: null }, tabs.tabs[1]] });
});

test('a tapped Session is there only when its Tab shows no page over it: an older answer with the page changes nothing', () => {
  const placing = { session: 's2' };
  const page: TabsState = { ...tabs, active: 't2' };
  expect([showsPlaced(page, placing), showsPlaced(placedIn(page, placing), placing)]).toEqual([false, true]);
});

test('a tapped page shows in the active Tab over its Session, and it is there when the PC shows it too', () => {
  const placing = { page: { id: 'inbox.main' } };
  const next = placedIn(tabs, placing);
  expect(next.tabs[0]).toEqual({ id: 't1', sessionId: 's1', page: { id: 'inbox.main' } });
  expect([showsPlaced(tabs, placing), showsPlaced(next, placing)]).toEqual([false, true]);
  expect(placingMessage(placing)).toEqual({ type: 'tab-page', page: { id: 'inbox.main' } });
});

test('a page that opens at another place keeps that place until the PC shows it too, for a short time only, and never over another page', () => {
  const page = { id: 'git.main', state: { repo: 'demo-game' } };
  const at = (state: unknown, id = 'git.main'): TabsState => ({ active: 't1', closed: [], tabs: [{ id: 't1', sessionId: null, page: { id, state } }] });
  const ahead = { page, until: 1000 };
  expect(pageKept(at({ repo: 'lamp-api' }), ahead, 500)).toBe(true);
  expect(pageKept(at({ repo: 'demo-game' }), ahead, 500)).toBe(false);
  expect(pageKept(at({ repo: 'lamp-api' }), ahead, 1000)).toBe(false);
  expect(pageKept(at({ repo: 'lamp-api' }, 'inbox.main'), ahead, 500)).toBe(false);
});
