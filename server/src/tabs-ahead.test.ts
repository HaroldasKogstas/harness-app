import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { ClientMessage } from '@harness/protocol';
import { newSessionStateOf } from '@harness/protocol/launch';
import { remoteTabStateOf } from '@harness/protocol/remote-frame';
import type { Tab, TabsState } from '@harness/protocol/tabs';
import { lateStep, tabsAhead } from '@harness/protocol/tabs-ahead';
import { migrations } from './migrations.ts';
import { openSideStore, type SideStore } from './side-store.ts';
import { openTabs, type TabStore } from './tabs.ts';

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-tabs-ahead-'));
  store = openSideStore(tmp, migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const hidden = (tab: Pick<Tab, 'sessionId'>): boolean => tab.sessionId === 'hidden';

function run(tabs: TabStore, message: ClientMessage): void {
  if (message.type === 'open-session') tabs.openSession(message.sessionId, { newTab: message.newTab, id: message.newId });
  if (message.type === 'tab-page') tabs.openPage(message.page, { newTab: message.newTab, id: message.newId });
  if (message.type === 'open-remote') tabs.openRemote(remoteTabStateOf(message) ?? { device: '', view: 'window' }, message.here, message.newTab, message.newId);
  if (message.type === 'tab-activate') tabs.activate(message.tab);
  if (message.type === 'tab-lock') tabs.lock(message.tab, message.locked);
  if (message.type === 'tab-close') tabs.close(message.tab, message.next);
  if (message.type === 'tab-page-state') tabs.setPageState(message.tab, message.state);
}

const shown = ({ tabs, active, layout }: TabsState) => ({ tabs, active, layout });

function morning(): { tabs: TabStore; ids: string[] } {
  const tabs = openTabs(store.db, Date.now, () => true, hidden);
  tabs.openSession('one');
  tabs.openSession('two', { newTab: true });
  tabs.openPage({ id: 'git.main', state: { repo: 'demo' } }, { newTab: true });
  tabs.openSession('four', { newTab: true });
  const ids = tabs.state().tabs.map((tab) => tab.id);
  tabs.lock(ids[0] ?? '', true);
  tabs.place(ids[3] ?? '', { group: tabs.state().layout?.id ?? '', side: 'right' });
  tabs.activate(ids[1] ?? '');
  return { tabs, ids };
}

const away: ClientMessage = { type: 'open-remote', device: 'desk-pc', view: 'session', session: '11111111-1111-4111-8111-111111111111', newTab: false };

test.each<[string, (ids: string[]) => ClientMessage[]]>([
  ['a row of a Session opens it in the active Tab', () => [{ type: 'open-session', sessionId: 'five' }]],
  ['a row of a Session beside a locked Tab opens a new Tab, and Ctrl+W goes back to the Tab before', (ids) => [{ type: 'tab-activate', tab: ids[0] ?? '' }, { type: 'open-session', sessionId: 'five', newId: 'n1' }, { type: 'tab-close', tab: 'n1' }]],
  ['a row of an open Session shows its Tab', () => [{ type: 'open-session', sessionId: 'four' }]],
  ['an incognito Session gets its own Tab', () => [{ type: 'open-session', sessionId: 'hidden', newId: 'n1' }]],
  ['Ctrl+T twice, a pick in the form, and a close of the last one', () => [lateStep({ type: 'tab-new' }, 'C:\\work\\demo', 'n1'), { type: 'tab-page-state', tab: 'n1', page: 'new-session', state: { ...newSessionStateOf(undefined), model: 'opus' } }, lateStep({ type: 'tab-new' }, null, 'n2'), { type: 'tab-close', tab: 'n2' }]],
  ['New Session in the active Tab', () => [lateStep({ type: 'tab-new-session', folder: 'C:\\work\\demo', worktree: true }, null, 'n1')]],
  ['a page opens in the active Tab, and a page that is open shows its Tab with the new place', (ids) => [{ type: 'tab-page', page: { id: 'settings' }, newId: 'n1' }, { type: 'tab-activate', tab: ids[0] ?? '' }, { type: 'tab-page', page: { id: 'git.main', state: { repo: 'other' } }, newId: 'n2' }]],
  ['the same page again changes nothing', (ids) => [{ type: 'tab-activate', tab: ids[2] ?? '' }, { type: 'tab-page', page: { id: 'git.main' }, newId: 'n1' }]],
  ['a Session of another PC opens in the active Tab, and a second click shows it again', (ids) => [{ ...away, newId: 'n1' } as ClientMessage, { type: 'tab-activate', tab: ids[0] ?? '' }, { ...away, newId: 'n2' } as ClientMessage]],
  ['a close of the active Tab that names the Tab that shows next', (ids) => [{ type: 'tab-activate', tab: ids[0] ?? '' }, { type: 'tab-close', tab: ids[0] ?? '', next: ids[2] }]],
  ['a close of the only Tab of a group, of a locked Tab, and of a Tab that is gone', (ids) => [{ type: 'tab-close', tab: ids[3] ?? '' }, { type: 'tab-lock', tab: ids[1] ?? '', locked: true }, { type: 'tab-close', tab: ids[1] ?? '' }, { type: 'tab-close', tab: ids[1] ?? '' }]],
])('while the engine server is away, the window shows the same Tabs as the engine server after it: %s', (_name, stepsOf) => {
  const { tabs, ids } = morning();
  const steps = stepsOf(ids);
  const ahead = tabsAhead(tabs.state(), steps, hidden);
  const again = openTabs(store.db, Date.now, () => true, hidden);

  for (const step of steps) run(again, step);

  expect(shown(ahead)).toEqual(shown(again.state()));
  expect(steps.reduce((state, step) => tabsAhead(state, [step], hidden), tabs.state()).tabs.map((tab) => tab.id)).toEqual(ahead.tabs.map((tab) => tab.id));
});

test('the ID that a window gave to a new Tab counts only while no other Tab has it', () => {
  const { tabs, ids } = morning();
  tabs.openSession('five', { newTab: true, id: ids[0] });
  expect(tabs.state().active).not.toBe(ids[0]);
  tabs.openSession('six', { newTab: true, id: 'n1' });
  expect(tabs.state().active).toBe('n1');
  tabs.close('n1');
  tabs.openSession('seven', { newTab: true, id: 'n1' });
  expect(tabs.state().active).not.toBe('n1');
});
