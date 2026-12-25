import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { newSessionStateOf } from '@harness/protocol/launch';
import { mainWindow, remoteTabOf, terminalPageOf, type TabsState, type WindowPreset } from '@harness/protocol/tabs';
import { migrations } from './migrations.ts';
import { openSideStore, type SideStore } from './side-store.ts';
import { groupsOf, layoutOf } from '@harness/protocol/tab-groups';
import { foreignTab, openTabs } from './tabs.ts';

let tmp: string;
let store: SideStore;
let now = 1000;

const clock = (): number => now++;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-tabs-'));
  store = openSideStore(tmp, migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const sessionsOf = (state: TabsState): Array<string | null> => state.tabs.map((tab) => tab.sessionId);
const activeSession = (state: TabsState): string | null | undefined => state.tabs.find((tab) => tab.id === state.active)?.sessionId;

test('the first start has one new Tab, and a new Tab goes at the end of the row and becomes active', () => {
  const tabs = openTabs(store.db, clock);
  expect(sessionsOf(tabs.state())).toEqual([null]);
  tabs.newTab();
  const state = tabs.state();
  expect(state.tabs).toHaveLength(2);
  expect(state.active).toBe(state.tabs[1]?.id);
  expect(state.tabs[0]?.id).not.toBe(state.tabs[1]?.id);
});

test('the new Tab of the first start keeps its ID at the next start, so its Draft stays with it', () => {
  const first = openTabs(store.db, clock).state();

  expect(openTabs(store.db, clock).state()).toEqual(first);
});

test('a new Tab holds its new Session after the first Prompt, and the held Sessions are known', () => {
  const tabs = openTabs(store.db, clock);
  const first = tabs.state().active;
  tabs.hold(first, 'session-a');
  expect(sessionsOf(tabs.state())).toEqual(['session-a']);
  expect([...tabs.held()]).toEqual(['session-a']);
});

test('open a Session: in the active Tab, in a new Tab, and the rule of one Session, one Tab moves you to the Tab that holds it', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openSession('session-a');
  expect(sessionsOf(tabs.state())).toEqual(['session-a']);
  tabs.openSession('session-b', { newTab: true });
  expect(sessionsOf(tabs.state())).toEqual(['session-a', 'session-b']);
  expect(activeSession(tabs.state())).toBe('session-b');
  tabs.openSession('session-a');
  expect(sessionsOf(tabs.state())).toEqual(['session-a', 'session-b']);
  expect(activeSession(tabs.state())).toBe('session-a');
  tabs.openSession('session-c');
  expect(sessionsOf(tabs.state())).toEqual(['session-c', 'session-b']);
  expect([...tabs.held()].sort()).toEqual(['session-b', 'session-c']);
});

test('open a Session whose Tab shows a page shows the Session in that Tab again, and Back returns to the page', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openSession('session-a');
  tabs.openPage({ id: 'search.main' });
  tabs.openSession('session-a');
  expect(tabs.state().tabs[0]).toMatchObject({ sessionId: 'session-a', page: null });
  tabs.back();
  expect(tabs.state().tabs[0]?.page?.id).toBe('search.main');
});

test('close a Tab: the Tab right of it becomes active, else the Tab left of it, and closing the last Tab opens a new Tab', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openSession('session-a');
  tabs.openSession('session-b', { newTab: true });
  tabs.openSession('session-c', { newTab: true });
  tabs.activate(tabs.state().tabs[1]?.id ?? '');
  tabs.close(tabs.state().active);
  expect(sessionsOf(tabs.state())).toEqual(['session-a', 'session-c']);
  expect(activeSession(tabs.state())).toBe('session-c');
  tabs.close(tabs.state().active);
  expect(activeSession(tabs.state())).toBe('session-a');
  tabs.close(tabs.state().active);
  expect(sessionsOf(tabs.state())).toEqual([null]);
  expect(tabs.state().closed.map((tab) => tab.sessionId)).toEqual(['session-a', 'session-c', 'session-b']);
});

test('reopen a closed Tab: at its old place in the row, or a move to the Tab that now holds its Session', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openSession('session-a');
  tabs.openSession('session-b', { newTab: true });
  tabs.close(tabs.state().active);
  const closed = tabs.state().closed[0]?.id ?? '';
  tabs.openSession('session-c', { newTab: true });
  tabs.reopen(closed);
  expect(sessionsOf(tabs.state())).toEqual(['session-a', 'session-b', 'session-c']);
  expect(activeSession(tabs.state())).toBe('session-b');
  expect(tabs.state().closed).toEqual([]);

  tabs.close(tabs.state().active);
  tabs.openSession('session-b', { newTab: true });
  tabs.activate(tabs.state().tabs[0]?.id ?? '');
  tabs.reopen(tabs.state().closed[0]?.id ?? '');
  expect(sessionsOf(tabs.state())).toEqual(['session-a', 'session-c', 'session-b']);
  expect(activeSession(tabs.state())).toBe('session-b');
});

test('the Harness keeps the last 25 closed Tabs, newest first', () => {
  const tabs = openTabs(store.db, clock);
  for (let i = 0; i < 30; i++) {
    tabs.openSession(`session-${i}`, { newTab: true });
    tabs.close(tabs.state().active);
  }
  const closed = tabs.state().closed;
  expect(closed).toHaveLength(25);
  expect(closed[0]?.sessionId).toBe('session-29');
  expect(closed[24]?.sessionId).toBe('session-5');
});

test('reopen the last closed Tab of the window: newest first, at its group and index, a gone Session skipped, also after a restart', () => {
  const gone = new Set<string>();
  const exists = (sessionId: string): boolean => !gone.has(sessionId);
  const tabs = openTabs(store.db, clock, exists);
  tabs.openSession('session-a');
  for (const id of ['b', 'c', 'd', 'e', 'f']) tabs.openSession(`session-${id}`, { newTab: true });
  const [, b, c, d, e, f] = tabs.state().tabs.map((tab) => tab.id);
  const left = groupsOf(layoutOf(tabs.state()))[0]?.id ?? '';
  tabs.place(e ?? '', { group: left, side: 'right' });
  const right = groupsOf(layoutOf(tabs.state()))[1]?.id ?? '';
  const other = tabs.toNewWindow(f ?? '') ?? '';
  tabs.window(other).newTab();
  for (const id of [b, c, e, d, f]) tabs.close(id ?? '');
  gone.add('session-c');
  expect(tabs.state().closed.map((tab) => tab.sessionId)).toEqual(['session-d', 'session-e', 'session-c', 'session-b']);
  expect(tabs.window(other).state().closed.map((tab) => tab.sessionId)).toEqual(['session-f']);

  const again = openTabs(store.db, clock, exists);
  again.reopenLast();
  expect(sessionsOf(again.state())).toEqual(['session-a', 'session-d']);
  expect(activeSession(again.state())).toBe('session-d');
  again.place(again.state().active, { group: groupsOf(layoutOf(again.state()))[0]?.id ?? '', side: 'right' });
  const groups = groupsOf(layoutOf(again.state())).map((group) => group.id);
  expect(groups).not.toContain(right);
  again.reopenLast();
  expect(groupsOf(layoutOf(again.state())).map((group) => group.tabs.length)).toEqual([1, 2]);
  again.reopenLast();
  expect(sessionsOf(again.state())).toEqual(['session-a', 'session-b', 'session-d', 'session-e']);
  expect(again.state().closed).toEqual([]);
  again.reopenLast();
  expect(sessionsOf(again.state())).toHaveLength(4);
  expect(again.window(other).state().closed.map((tab) => tab.sessionId)).toEqual(['session-f']);

  for (let i = 0; i < 30; i++) {
    again.openSession(`session-${i}`, { newTab: true });
    again.close(again.state().active);
  }
  expect(again.state().closed).toHaveLength(25);
  expect(again.window(other).state().closed).toHaveLength(1);
});

test('a drag moves a Tab to a new place in the row', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openSession('session-a');
  tabs.openSession('session-b', { newTab: true });
  tabs.openSession('session-c', { newTab: true });
  tabs.move(tabs.state().tabs[2]?.id ?? '', 0);
  expect(sessionsOf(tabs.state())).toEqual(['session-c', 'session-a', 'session-b']);
  tabs.move(tabs.state().tabs[0]?.id ?? '', 2);
  expect(sessionsOf(tabs.state())).toEqual(['session-a', 'session-b', 'session-c']);
});

test('after a restart, the Tabs, their order, the active Tab, their pages, and the closed Tabs come back', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openSession('session-a');
  tabs.openSession('session-b', { newTab: true });
  tabs.openSession('session-c', { newTab: true });
  tabs.close(tabs.state().active);
  tabs.newTab();
  tabs.openPage({ id: 'search', state: { query: 'made up' } });
  tabs.move(tabs.state().tabs[1]?.id ?? '', 0);
  tabs.activate(tabs.state().tabs[0]?.id ?? '');
  const before = tabs.state();
  store.close();

  store = openSideStore(tmp, migrations);
  expect(openTabs(store.db, clock).state()).toEqual(before);
});

test('each change tells the listeners the new state', () => {
  const tabs = openTabs(store.db, clock);
  const seen: TabsState[] = [];
  const stop = tabs.subscribe((state) => seen.push(state));
  tabs.newTab();
  tabs.close(tabs.state().active);
  stop();
  tabs.newTab();
  expect(seen.map((state) => state.tabs.length)).toEqual([2, 1]);
});

test('when the Claude app rewinds a Session that a Tab holds, the Tab follows the new transcript, also after a restart', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openSession('session-a');
  tabs.openSession('session-b', { newTab: true });
  const seen: TabsState[] = [];
  tabs.subscribe((state) => seen.push(state));
  tabs.moved([{ from: 'session-a', to: 'session-a2' }]);
  expect(sessionsOf(tabs.state())).toEqual(['session-a2', 'session-b']);
  expect(seen).toHaveLength(1);
  store.close();
  store = openSideStore(tmp, migrations);
  expect(sessionsOf(openTabs(store.db, clock).state())).toEqual(['session-a2', 'session-b']);
});

const pageOf = (state: TabsState): string | undefined => state.tabs.find((tab) => tab.id === state.active)?.page?.id;

test('a page opens in front of the Session of the Tab, Back returns to the Session, and Forward brings the page back with its state', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openSession('session-a');
  tabs.openPage({ id: 'sample.main', state: { filter: 'one' } });
  expect([activeSession(tabs.state()), pageOf(tabs.state())]).toEqual(['session-a', 'sample.main']);
  tabs.setPageState(tabs.state().active, { filter: 'two' });
  tabs.back();
  expect([activeSession(tabs.state()), pageOf(tabs.state())]).toEqual(['session-a', undefined]);
  tabs.forward();
  expect(tabs.state().tabs[0]?.page).toEqual({ id: 'sample.main', state: { filter: 'two' } });
});

test('Session goes back over the pages to the Session of the Tab as one move, and Forward brings each page back', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openSession('session-a');
  tabs.openPage({ id: 'git.main' });
  tabs.openPage({ id: 'inbox.main' });
  tabs.openPage({ id: 'stats.main' });
  tabs.toSession();
  expect([activeSession(tabs.state()), pageOf(tabs.state())]).toEqual(['session-a', undefined]);
  tabs.toSession();
  tabs.forward();
  expect(pageOf(tabs.state())).toBe('git.main');
  tabs.forward();
  tabs.forward();
  expect(pageOf(tabs.state())).toBe('stats.main');
  tabs.back();
  tabs.back();
  tabs.back();
  expect([activeSession(tabs.state()), pageOf(tabs.state())]).toEqual(['session-a', undefined]);
});

test('Session takes a Tab with no Session back to its New Session form with its state, or to a new form, and in a locked Tab opens the form in a new Tab', () => {
  const tabs = openTabs(store.db, clock);
  const form = { id: 'new-session', state: { folder: 'C:/work/demo' } };
  tabs.setPageState(tabs.state().active, form.state);
  tabs.openPage({ id: 'git.main' });
  tabs.openPage({ id: 'inbox.main' });
  tabs.toSession();
  expect(tabs.state().tabs[0]?.page).toEqual(form);
  tabs.toSession();
  tabs.forward();
  expect(pageOf(tabs.state())).toBe('git.main');

  tabs.newTab({ id: 'stats.main' });
  tabs.toSession();
  expect([tabs.state().tabs.length, activeSession(tabs.state()), pageOf(tabs.state())]).toEqual([2, null, undefined]);
  tabs.back();
  expect(pageOf(tabs.state())).toBe('stats.main');

  tabs.lock(tabs.state().active, true);
  tabs.toSession();
  expect([tabs.state().tabs.length, pageOf(tabs.state())]).toEqual([3, undefined]);
});

test('a Session of another PC counts as a Session: Session leaves it there, goes back to it from a page, and Back to one that is open in another Tab shows that Tab', () => {
  const tabs = openTabs(store.db, clock);
  const remote = { device: '6f1c2a90-3b4d-4e5f-8a7b-1c2d3e4f5a6b', view: 'session', sessionId: 'c3d4e5f6-0000-4000-8000-000000000001' } as const;
  const shown = (): string | null | undefined => remoteTabOf(tabs.state().tabs.find((tab) => tab.id === tabs.state().active)?.page)?.sessionId;
  tabs.openSession('session-a');
  tabs.openRemote(remote, undefined, false);
  tabs.toSession();
  expect(shown()).toBe(remote.sessionId);
  tabs.openPage({ id: 'git.main' });
  tabs.toSession();
  expect([tabs.state().tabs.length, shown()]).toEqual([1, remote.sessionId]);
  tabs.forward();
  expect(pageOf(tabs.state())).toBe('git.main');
  tabs.openSession('session-b');
  tabs.openRemote(remote, undefined, true);
  const other = tabs.state().active;
  tabs.activate(tabs.state().tabs[0]?.id ?? '');
  tabs.back();
  tabs.back();
  expect([tabs.state().tabs.length, tabs.state().active, shown()]).toEqual([2, other, remote.sessionId]);
});

test('a switch to another Session is a step, a new step clears Forward, and Back does nothing with no history', () => {
  const tabs = openTabs(store.db, clock);
  tabs.back();
  expect(sessionsOf(tabs.state())).toEqual([null]);
  tabs.openSession('session-a');
  tabs.openSession('session-b');
  tabs.back();
  expect(activeSession(tabs.state())).toBe('session-a');
  tabs.openSession('session-c');
  tabs.forward();
  expect(activeSession(tabs.state())).toBe('session-c');
  tabs.back();
  tabs.back();
  expect(activeSession(tabs.state())).toBe(null);
});

test('each Tab keeps at most 50 steps', () => {
  const tabs = openTabs(store.db, clock);
  for (let i = 0; i < 60; i++) tabs.openSession(`session-${i}`);
  for (let i = 0; i < 60; i++) tabs.back();
  expect(activeSession(tabs.state())).toBe('session-9');
});

test('Back skips a step whose Session is gone, and Back to a Session that another Tab holds moves you to that Tab', () => {
  const gone = new Set(['session-b']);
  const tabs = openTabs(store.db, clock, (sessionId) => !gone.has(sessionId));
  tabs.openSession('session-a');
  tabs.openSession('session-b');
  tabs.openSession('session-c');
  tabs.back();
  expect(activeSession(tabs.state())).toBe('session-a');
  tabs.openSession('session-d');
  tabs.openSession('session-e');
  tabs.openSession('session-d', { newTab: true });
  const [first, second] = tabs.state().tabs.map((tab) => tab.id);
  tabs.activate(first ?? '');
  tabs.back();
  expect(tabs.state().active).toBe(second);
  tabs.activate(first ?? '');
  tabs.back();
  expect(activeSession(tabs.state())).toBe('session-a');
});

test('when the Session of a Tab is gone, the Tab goes Back, and with no history it shows the New Session page', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openSession('session-a');
  tabs.openSession('session-b');
  tabs.openSession('session-c', { newTab: true });
  tabs.gone('session-b');
  tabs.gone('session-c');
  expect(sessionsOf(tabs.state())).toEqual(['session-a', null]);
});

test('when the Session list is complete, each Tab whose Session is gone goes Back, also a Session that was deleted while the Harness did not run', () => {
  const gone = new Set<string>();
  const tabs = openTabs(store.db, clock, (sessionId) => !gone.has(sessionId));
  tabs.openSession('session-a');
  tabs.openSession('session-b');
  tabs.openSession('session-c', { newTab: true });
  tabs.openSession('session-d', { newTab: true });
  gone.add('session-b');
  gone.add('session-c');
  tabs.dropGone();
  expect(sessionsOf(tabs.state())).toEqual(['session-a', null, 'session-d']);
});

test('while the active Tab is locked, a Session, a page, and a follow open in a new Tab, a Session that a Tab holds moves you there, and the locked Tab keeps its page', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openSession('session-a');
  const locked = tabs.state().active;
  tabs.lock(locked, true);
  tabs.openSession('session-b');
  expect(sessionsOf(tabs.state())).toEqual(['session-a', 'session-b']);
  tabs.activate(locked);
  tabs.openPage({ id: 'stats.main' });
  expect(tabs.state().tabs.map((tab) => tab.page?.id ?? null)).toEqual([null, null, 'stats.main']);
  tabs.activate(locked);
  tabs.openSession('session-b');
  expect(activeSession(tabs.state())).toBe('session-b');
  expect(tabs.state().tabs).toHaveLength(3);
  tabs.follow(locked, 'session-c');
  expect(sessionsOf(tabs.state())).toEqual(['session-a', 'session-b', null, 'session-c']);
  expect(activeSession(tabs.state())).toBe('session-c');
  tabs.lock(locked, false);
  tabs.activate(locked);
  tabs.openSession('session-d');
  expect(sessionsOf(tabs.state())).toEqual(['session-d', 'session-b', null, 'session-c']);
});

test('a locked Tab that already shows the page keeps it in place', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openPage({ id: 'settings' });
  tabs.lock(tabs.state().active, true);
  tabs.openPage({ id: 'settings', state: { section: 'keys' } });
  expect(tabs.state().tabs.map((tab) => tab.page)).toEqual([{ id: 'settings', state: { section: 'keys' } }]);
});

test('a page that opens again with no state while it shows keeps its state, and one Back leaves it', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openSession('session-a');
  const tab = tabs.state().active;
  tabs.openPage({ id: 'search.main' });
  tabs.setPageState(tab, { main: 'alpha' });
  tabs.openPage({ id: 'search.main' });
  expect(tabs.state().tabs.map((item) => item.page)).toEqual([{ id: 'search.main', state: { main: 'alpha' } }]);
  tabs.back();
  expect(tabs.state().tabs.map((item) => [item.sessionId, item.page])).toEqual([['session-a', null]]);
});

test('Back and Forward do nothing while the Tab is locked', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openSession('session-a');
  tabs.openSession('session-b');
  tabs.back();
  tabs.lock(tabs.state().active, true);
  tabs.forward();
  expect(activeSession(tabs.state())).toBe('session-a');
  tabs.lock(tabs.state().active, false);
  tabs.forward();
  tabs.lock(tabs.state().active, true);
  tabs.back();
  expect(activeSession(tabs.state())).toBe('session-b');
});

test('the lock survives a restart, and a closed Tab that you reopen keeps its lock', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openSession('session-a');
  tabs.lock(tabs.state().active, true);
  tabs.openSession('session-b', { newTab: true });
  store.close();

  store = openSideStore(tmp, migrations);
  const again = openTabs(store.db, clock);
  expect(again.state().tabs.map((tab) => tab.locked)).toEqual([true, false]);
  again.close(again.state().tabs[0]?.id ?? '');
  expect(again.state().closed[0]?.locked).toBe(true);
  again.reopen(again.state().closed[0]?.id ?? '');
  expect(again.state().tabs.map((tab) => [tab.sessionId, tab.locked])).toEqual([
    ['session-a', true],
    ['session-b', false],
  ]);
});

test('a page opens in a new Tab, and the history of each Tab and of each closed Tab survives a restart and a reopen', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openSession('session-a');
  tabs.openPage({ id: 'sample.main' }, { newTab: true });
  expect(tabs.state().tabs.map((tab) => [tab.sessionId, tab.page?.id ?? null])).toEqual([
    ['session-a', null],
    [null, 'sample.main'],
  ]);
  tabs.activate(tabs.state().tabs[0]?.id ?? '');
  tabs.openSession('session-b');
  tabs.openSession('session-c', { newTab: true });
  tabs.close(tabs.state().tabs[0]?.id ?? '');
  tabs.openSession('session-d');
  store.close();

  store = openSideStore(tmp, migrations);
  const again = openTabs(store.db, clock);
  again.back();
  expect(activeSession(again.state())).toBe('session-c');
  again.reopen(again.state().closed[0]?.id ?? '');
  expect(activeSession(again.state())).toBe('session-b');
  again.back();
  expect(activeSession(again.state())).toBe('session-a');
});

test('Run on a New Session page turns its Tab into a Terminal Tab, the page leaves the history, and the Tab comes back after a restart', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openSession('s1');
  tabs.openPage({ id: 'new-session', state: { folder: 'C:/work/motor', mode: 'terminal' } });
  const tab = tabs.state().active;
  const page = { id: 'terminal', state: { owner: 'run:1', folder: 'C:/work/motor', project: 'C:/work/motor', command: 'worktree-01', shell: 'powershell' } };
  tabs.runPage(tab, page);

  expect(tabs.state().tabs).toEqual([{ id: tab, sessionId: 's1', page, locked: false }]);
  expect(tabs.pages()).toEqual([page]);
  expect(openTabs(store.db, clock).state().tabs[0]?.page).toEqual(page);
  tabs.back();
  expect(tabs.state().tabs[0]?.page).toBeNull();
  expect(tabs.pages()).toEqual([page]);
});

test('Run on a New Session page in a locked Tab opens the Terminal Tab in a new Tab', () => {
  const tabs = openTabs(store.db, clock);
  const locked = tabs.state().active;
  tabs.setPageState(locked, { folder: 'C:/work/motor', mode: 'terminal' });
  tabs.lock(locked, true);
  const page = { id: 'terminal', state: { owner: 'run:1', folder: 'C:/work/motor', project: null, command: '', shell: 'cmd' } };
  tabs.runPage(locked, page);

  const state = tabs.state();
  expect(state.tabs.map((tab) => tab.page?.id)).toEqual(['new-session', 'terminal']);
  expect(state.active).toBe(state.tabs[1]?.id);
});

test('Tab groups: a split, a close, and a new Tab keep the layout, which comes back at the next start, and an older build that changed the Tab rows still loads', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openSession('session-a');
  tabs.openSession('session-b', { newTab: true });
  tabs.openSession('session-c', { newTab: true });
  const [a, b, c] = tabs.state().tabs.map((tab) => tab.id);
  const main = groupsOf(layoutOf(tabs.state()))[0]?.id ?? '';
  tabs.place(b ?? '', { group: main, side: 'right' });
  expect(activeSession(tabs.state())).toBe('session-b');
  expect(groupsOf(layoutOf(tabs.state())).map((group) => group.tabs)).toEqual([[a, c], [b]]);
  tabs.newTab();
  expect(groupsOf(layoutOf(tabs.state())).map((group) => group.tabs.length)).toEqual([2, 2]);
  tabs.activate(a ?? '');
  tabs.closeOthers(a ?? '');
  expect(sessionsOf(tabs.state())).toEqual(['session-a', 'session-b', null]);
  expect(openTabs(store.db, clock).state()).toEqual(tabs.state());

  store.db.exec(`DELETE FROM tabs WHERE session_id = 'session-b'`);
  const reopened = openTabs(store.db, clock).state();
  expect(groupsOf(layoutOf(reopened)).map((group) => group.tabs.length)).toEqual([1, 1]);
});

test('windows: a Tab moves to a new window with its history, the only Tab of a window cannot leave, and each window comes back with its Tabs', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openSession('session-a');
  tabs.openSession('session-b', { newTab: true });
  tabs.openSession('session-c');
  const moving = tabs.state().active;
  const fronts: string[] = [];
  tabs.onFront((window) => fronts.push(window));
  const window = tabs.toNewWindow(moving, { x: 10, y: 20, width: 1100, height: 700 }) ?? '';
  expect(sessionsOf(tabs.state())).toEqual(['session-a']);
  expect(sessionsOf(tabs.window(window).state())).toEqual(['session-c']);
  expect(tabs.windows()).toEqual([{ id: window, preset: null, place: { x: 10, y: 20, width: 1100, height: 700 } }]);
  expect(tabs.panels(window)).toEqual({ sidebarHidden: true, railHidden: true, statusHidden: false, pageRailHidden: true });
  expect(tabs.toNewWindow(moving)).toBeNull();
  tabs.window(window).back();
  expect(sessionsOf(tabs.window(window).state())).toEqual(['session-b']);

  tabs.openSession('session-b');
  expect(fronts).toEqual([window]);
  expect(sessionsOf(tabs.state())).toEqual(['session-a']);
  tabs.window(window).openSession('session-a');
  expect(fronts).toEqual([window, 'main']);
  expect([...tabs.held()].sort()).toEqual(['session-a', 'session-b']);

  store.close();
  store = openSideStore(tmp, migrations);
  const again = openTabs(store.db, clock);
  expect(again.windows()).toEqual([{ id: window, preset: null }]);
  expect(sessionsOf(again.state())).toEqual(['session-a']);
  expect(sessionsOf(again.window(window).state())).toEqual(['session-b']);
  expect(again.panels(window)).toEqual({ sidebarHidden: true, railHidden: true, statusHidden: false, pageRailHidden: true });
});

test('windows: the last Tab that leaves an extra window closes it, a closed window puts its Tabs in the closed list, and the main window always keeps a Tab', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openSession('session-a');
  tabs.openSession('session-b', { newTab: true });
  tabs.openSession('session-c', { newTab: true });
  const [a, b, c] = tabs.state().tabs.map((tab) => tab.id);
  const first = tabs.toNewWindow(b ?? '') ?? '';
  const second = tabs.toNewWindow(c ?? '') ?? '';
  const group = groupsOf(layoutOf(tabs.state()))[0]?.id ?? '';
  tabs.window(second).place(b ?? '', { group, index: 0 });
  expect(tabs.windows().map((item) => item.id)).toEqual([first, second]);
  tabs.window(mainWindow).place(b ?? '', { group, index: 0 });
  expect(sessionsOf(tabs.state())).toEqual(['session-b', 'session-a']);
  expect(tabs.windows().map((item) => item.id)).toEqual([second]);
  expect(first).not.toBe(second);

  tabs.window(second).newTab();
  tabs.closeWindow(second);
  expect(tabs.windows()).toEqual([]);
  expect(tabs.state().closed.map((tab) => tab.sessionId)).toEqual([null, 'session-c']);
  tabs.reopen(tabs.state().closed[1]?.id ?? '');
  expect(sessionsOf(tabs.state())).toEqual(['session-b', 'session-a', 'session-c']);

  const third = tabs.toNewWindow(c ?? '') ?? '';
  tabs.close(c ?? '');
  expect(tabs.windows()).toEqual([]);
  expect(tabs.window(third).state().tabs).toEqual([]);
  tabs.close(a ?? '');
  tabs.toNewWindow(b ?? '');
  expect(tabs.state().tabs).toHaveLength(1);
  tabs.window(mainWindow).place(b ?? '', { group: groupsOf(layoutOf(tabs.state()))[0]?.id ?? '' });
  tabs.close(b ?? '');
  expect(sessionsOf(tabs.state())).toEqual([null]);
});

test('windows: an older build that wrote all Tabs into one window still loads, and a Tab of a window that is gone comes to the main window', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openSession('session-a');
  tabs.openSession('session-b', { newTab: true });
  const window = tabs.toNewWindow(tabs.state().active) ?? '';
  store.db.exec('DELETE FROM tab_windows');
  expect(sessionsOf(openTabs(store.db, clock).state())).toEqual(['session-a', 'session-b']);

  const older = openTabs(store.db, clock);
  const moved = older.toNewWindow(older.state().tabs[1]?.id ?? '') ?? '';
  store.db.exec('UPDATE tabs SET window_id = NULL');
  const again = openTabs(store.db, clock);
  expect(sessionsOf(again.state())).toEqual(['session-a', 'session-b']);
  expect(again.windows()).toEqual([]);
  expect(window).not.toBe(moved);
});

test('window presets: a preset opens a window with new Tab IDs, takes in a held Session, leaves out a gone Session, starts a new shell, and opens once', () => {
  const tabs = openTabs(store.db, clock, (sessionId) => sessionId !== 'session-gone');
  tabs.openSession('session-a');
  tabs.openSession('session-b', { newTab: true });
  const terminal = { id: 'terminal', state: { owner: 'run:1', folder: 'C:/work/motor', project: 'C:/work/motor', command: 'npm test', shell: 'powershell' } };
  const preset: WindowPreset = {
    id: 'four',
    name: 'Four',
    icon: 'harness',
    state: {
      tabs: [
        { id: 'p1', sessionId: 'session-b', page: null },
        { id: 'p2', sessionId: 'session-gone', page: null },
        { id: 'p3', sessionId: null, page: { id: 'git.main', state: { repo: 'C:/work/motor' } }, locked: true },
        { id: 'p4', sessionId: null, page: terminal },
      ],
      active: 'p3',
      layout: { kind: 'split', id: 's', dir: 'row', ratio: 0.4, first: { kind: 'group', id: 'g1', tabs: ['p1', 'p2'], active: 'p1' }, second: { kind: 'group', id: 'g2', tabs: ['p3', 'p4'], active: 'p3' } },
      panels: { sidebarHidden: true, railHidden: false, statusHidden: false, pageRailHidden: true },
    },
  };
  const window = tabs.openPreset(preset);
  const state = tabs.window(window).state();
  expect(sessionsOf(tabs.state())).toEqual(['session-a']);
  expect(state.tabs.map((tab) => [tab.sessionId, tab.page?.id ?? null, tab.locked])).toEqual([
    ['session-b', null, false],
    [null, 'git.main', true],
    [null, 'terminal', false],
  ]);
  expect(state.tabs.some((tab) => ['p1', 'p3', 'p4'].includes(tab.id))).toBe(false);
  expect(state.tabs.find((tab) => tab.id === state.active)?.page?.id).toBe('git.main');
  expect(terminalPageOf(state.tabs[2]?.page)?.owner).not.toBe('run:1');
  expect(groupsOf(layoutOf(state)).map((group) => group.tabs.length)).toEqual([1, 2]);
  expect(tabs.windows()).toEqual([{ id: window, preset: 'four' }]);
  expect(tabs.panels(window)).toEqual({ sidebarHidden: true, railHidden: false, statusHidden: false, pageRailHidden: true });
  expect(tabs.openPreset(preset)).toBe(window);
  expect(tabs.snapshot(window)?.tabs.map((tab) => tab.page?.id ?? tab.sessionId)).toEqual(['session-b', 'git.main', 'terminal']);
});

test('a remote window keeps its own Tabs: no local window lists it, finds its Sessions, or gets its closed Tabs', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openSession('session-a');
  const remote = 'remote:travel-laptop:s-session-a';
  tabs.touch(remote);
  const own = tabs.window(remote);
  own.openSession('session-a');
  expect(sessionsOf(own.state())).toEqual(['session-a']);
  expect(sessionsOf(tabs.state())).toEqual(['session-a']);
  expect(tabs.windows()).toEqual([]);
  own.openSession('session-b', { newTab: true });
  const closing = own.state().tabs.find((tab) => tab.sessionId === 'session-b')?.id ?? '';
  tabs.window(mainWindow).close(closing);
  expect(own.state().tabs).toHaveLength(2);
  own.close(closing);
  expect(tabs.state().closed).toEqual([]);
  expect(own.state().closed.map((tab) => tab.sessionId)).toEqual(['session-b']);
  tabs.openSession('session-b');
  expect(own.state().tabs).toHaveLength(1);
  expect(tabs.toNewWindow(own.state().tabs[0]?.id ?? '')).toBeNull();
  tabs.closeWindow(remote);
  expect(tabs.state().closed).toEqual([]);
  expect(tabs.state(remote).tabs).toEqual([]);
});

test('the window of a sent form goes after an hour, and a form with no Session stays as each remote window does', () => {
  let time = 1000;
  const tabs = openTabs(store.db, () => time);
  const sent = 'remote:travel-laptop:p-new-session-a1b2c3d4e5';
  const open = 'remote:travel-laptop:p-new-session-f6a7b8c9d0';
  for (const window of [sent, open]) tabs.touch(window)();
  tabs.window(sent).openSession('session-a');
  const windows = (): boolean[] => [sent, open].map((window) => tabs.window(window).state().tabs.length > 0);
  time += 30 * 60 * 1000;
  tabs.touch('remote:travel-laptop:s-session-a');
  expect(windows()).toEqual([true, true]);
  time += 60 * 60 * 1000;
  tabs.touch('remote:travel-laptop:s-session-a');
  expect(windows()).toEqual([false, true]);
});

test('the window of a frame stays while a client uses it, also after hours, and goes an hour after its last client left', () => {
  let time = 1000;
  const tabs = openTabs(store.db, () => time);
  const frame = 'remote:travel-laptop:f-a1b2c3d4e5f6';
  const other = 'remote:travel-laptop:p-git.main';
  const [first, second] = [tabs.touch(frame), tabs.touch(frame)];
  tabs.window(frame).openSession('session-a');
  const kept = (): boolean => {
    tabs.touch(other);
    return tabs.window(frame).state().tabs.length > 0;
  };
  time += 5 * 60 * 60 * 1000;
  expect(kept()).toBe(true);
  first();
  time += 5 * 60 * 60 * 1000;
  expect(kept()).toBe(true);
  second();
  time += 50 * 60 * 1000;
  expect(kept()).toBe(true);
  time += 11 * 60 * 1000;
  expect(kept()).toBe(false);
});

test('a remote window stays through a restart and goes after 30 days with no client', () => {
  const day = 24 * 60 * 60 * 1000;
  let at = 5 * day;
  const tabs = openTabs(store.db, () => at);
  const remote = 'remote:travel-laptop:p-git.main';
  tabs.touch(remote);
  tabs.window(remote).openPage({ id: 'git.main' });
  at += 29 * day;
  expect(openTabs(store.db, () => at).state(remote).tabs.map((tab) => tab.page?.id)).toEqual(['git.main']);
  at += 2 * day;
  const later = openTabs(store.db, () => at);
  expect(later.state(remote).tabs).toEqual([]);
  expect(later.state().tabs.map((tab) => tab.page?.id ?? null)).toEqual([null]);
});

test('open-remote opens a remote Tab once, and the same Device and Session again activates it', () => {
  const tabs = openTabs(store.db, clock);
  const state = { device: '6f1c2a90-3b4d-4e5f-8a7b-1c2d3e4f5a6b', view: 'session' as const, sessionId: 'session-x', title: 'Fix the build' };
  tabs.openRemote(state);
  tabs.newTab();
  tabs.openRemote({ ...state, title: 'Other title' });
  const now = tabs.state();
  const remote = now.tabs.filter((tab) => tab.page?.id === 'remote');
  expect(remote).toHaveLength(1);
  expect(now.active).toBe(remote[0]?.id);
  expect(remote[0]?.sessionId).toBeNull();
  tabs.openRemote({ device: '6f1c2a90-3b4d-4e5f-8a7b-1c2d3e4f5a6b', view: 'page', page: 'git' });
  expect(openTabs(store.db, clock).state().tabs.map((tab) => (tab.page?.state as { view?: string } | undefined)?.view ?? null)).toEqual([null, 'session', null, 'page']);
});

test('a second New Session open of the same Device with another folder activates its remote Tab with that folder, and one with no folder keeps it', () => {
  const tabs = openTabs(store.db, clock);
  const page = { device: '6f1c2a90-3b4d-4e5f-8a7b-1c2d3e4f5a6b', view: 'page' as const, page: 'new-session' };
  tabs.openRemote({ ...page, folder: 'C:\\work\\demo' });
  tabs.newTab();
  tabs.openRemote({ ...page, folder: 'C:\\work\\demo-game' });
  const folders = (): unknown[] => tabs.state().tabs.flatMap((tab) => (tab.page?.id === 'remote' ? [(tab.page.state as { folder?: string }).folder] : []));
  expect(folders()).toEqual(['C:\\work\\demo-game']);
  expect(tabs.state().tabs.find((tab) => tab.id === tabs.state().active)?.page?.id).toBe('remote');
  tabs.openRemote(page);
  expect(folders()).toEqual(['C:\\work\\demo-game']);
});

test('a pick of another PC turns the New Session Tab into its remote page in place, Back shows the form again, and a locked Tab stays', () => {
  const tabs = openTabs(store.db, clock);
  const form = { id: 'new-session', state: { folder: 'C:\\work\\demo' } };
  tabs.newTab(form);
  const id = tabs.state().active;
  const state = { device: '6f1c2a90-3b4d-4e5f-8a7b-1c2d3e4f5a6b', view: 'page' as const, page: 'new-session', folder: 'D:\\code\\demo', form: 'a1b2c3d4e5' };
  expect(tabs.openRemote(state, id)).toBeNull();
  expect(tabs.state().active).toBe(id);
  expect(tabs.state().tabs.find((tab) => tab.id === id)?.page).toEqual({ id: 'remote', state });
  tabs.newTab();
  tabs.back(id);
  expect(tabs.state().tabs.find((tab) => tab.id === id)?.page).toEqual(form);
  tabs.lock(id, true);
  const moved = tabs.openRemote(state, id);
  expect(moved).toBe(tabs.state().active);
  expect(tabs.state().tabs.find((tab) => tab.id === id)?.page).toEqual(form);
  tabs.back(moved ?? '');
  expect(tabs.state().tabs.find((tab) => tab.id === moved)?.page).toEqual(form);
});

test('a New Session page of another PC that an older build saved comes back as a form of this PC that runs there, and a Terminal there stays a remote Tab', () => {
  const tabs = openTabs(store.db, clock);
  const device = '6f1c2a90-3b4d-4e5f-8a7b-1c2d3e4f5a6b';
  const page = { device, view: 'page' as const, page: 'new-session', folder: 'D:\\code\\demo' };
  tabs.openRemote({ ...page, place: 'D:\\code\\demo-fix', form: 'a1b2c3d4e5' });
  tabs.openRemote({ ...page, terminal: 'f6e5d4c3b2' });
  const saved = openTabs(store.db, clock).state().tabs.map((tab) => tab.page);
  expect(newSessionStateOf(saved[1]?.state).away).toEqual({ device, folder: 'D:\\code\\demo', worktreeFolder: 'D:\\code\\demo-fix', extraFolders: [] });
  expect(saved.map((item) => item?.id ?? null)).toEqual([null, 'new-session', 'remote']);
});

test('the form of a Tab stays the same through a change of its state and under a page that covers it, and another form, a Session, a remote page, a Terminal, and a closed Tab are not that form', () => {
  const tabs = openTabs(store.db, clock);
  const id = tabs.state().active;
  const form = tabs.formOf(id);
  expect(form).not.toBeNull();
  tabs.setPageState(id, { name: 'Fix the build' });
  expect(tabs.formOf(id)).toBe(form);
  tabs.openPage({ id: 'settings' });
  tabs.openPage({ id: 'git.main' });
  expect(tabs.formOf(id)).toBe(form);
  tabs.back(id);
  tabs.back(id);
  expect(tabs.formOf(id)).toBe(form);

  tabs.openPage({ id: 'new-session', state: { folder: 'C:\\work\\demo' } });
  const other = tabs.formOf(id);
  expect(other).not.toBeNull();
  expect(other).not.toBe(form);
  tabs.openSession('session-a');
  expect(tabs.formOf(id)).toBeNull();
  tabs.openPage({ id: 'settings' });
  expect(tabs.formOf(id)).toBeNull();
  tabs.back(id);
  tabs.back(id);
  expect(tabs.formOf(id)).toBe(other);
  tabs.openRemote({ device: '6f1c2a90-3b4d-4e5f-8a7b-1c2d3e4f5a6b', view: 'page', page: 'new-session', form: 'a1b2c3d4e5' }, id);
  expect(tabs.formOf(id)).toBeNull();
  tabs.back(id);
  tabs.runPage(id, { id: 'terminal', state: { owner: 'run:1', folder: 'C:\\work\\demo', project: null, command: '', shell: 'cmd' } });
  expect(tabs.formOf(id)).toBeNull();
  tabs.close(id);
  expect(tabs.formOf(id)).toBeNull();
});

test('a message of a remote window that names a Tab or a Tab Draft of another window is foreign', () => {
  const tabs = openTabs(store.db, clock);
  const local = tabs.state().active;
  const remote = 'remote:travel-laptop:main';
  tabs.touch(remote);
  const own = tabs.state(remote).active;
  const draft = { parts: [{ kind: 'text' as const, text: 'Fix the build' }], cursor: 0 };
  expect(foreignTab(tabs, { type: 'send-prompt', tab: local, draft }, remote)).toBe(true);
  expect(foreignTab(tabs, { type: 'draft-load', owner: `tab:${local}` }, remote)).toBe(true);
  expect(foreignTab(tabs, { type: 'tab-close', tab: own }, mainWindow)).toBe(true);
  expect(foreignTab(tabs, { type: 'admin-mode', sessionId: null, tab: own, on: true }, mainWindow)).toBe(true);
  expect(foreignTab(tabs, { type: 'send-prompt', tab: own, draft }, remote)).toBe(false);
  expect(foreignTab(tabs, { type: 'fork', source: 'session-a', start: { kind: 'end' }, tab: 'new' }, remote)).toBe(false);
  expect(foreignTab(tabs, { type: 'tab-close', tab: local }, 'extra-window')).toBe(false);
});

test('a new Tab that closes before you go to another Tab takes you back to the Tab that you came from, and after a switch the neighbor becomes active', () => {
  const tabs = openTabs(store.db, clock);
  for (const id of ['session-a', 'session-b', 'session-c']) tabs.openSession(id, { newTab: true });
  const [, a, b, c] = tabs.state().tabs.map((tab) => tab.id);
  tabs.activate(a ?? '');
  tabs.newTab();
  const first = tabs.state().active;
  tabs.newTab();
  tabs.close(tabs.state().active);
  expect(tabs.state().active).toBe(first);
  tabs.close(first);
  expect(tabs.state().active).toBe(a);

  tabs.newTab();
  const later = tabs.state().active;
  tabs.activate(b ?? '');
  tabs.activate(later);
  tabs.close(later);
  expect(tabs.state().active).toBe(c);
});

test('a page that opens from a locked Tab goes to the Tab that shows the page, with its new state, and Ctrl+click and New Session still make one more Tab', () => {
  const tabs = openTabs(store.db, clock);
  tabs.openSession('session-a');
  const locked = tabs.state().active;
  tabs.lock(locked, true);
  const pages = (): Array<unknown> => tabs.state().tabs.map((tab) => tab.page);
  tabs.openPage({ id: 'settings', state: { section: 'keys' } });
  const settings = tabs.state().active;
  tabs.activate(locked);
  tabs.openPage({ id: 'settings' });
  expect([tabs.state().active, pages()]).toEqual([settings, [null, { id: 'settings', state: { section: 'keys' } }]]);
  tabs.activate(locked);
  tabs.openPage({ id: 'settings', state: { section: 'updates' } });
  expect([tabs.state().active, pages()]).toEqual([settings, [null, { id: 'settings', state: { section: 'updates' } }]]);
  tabs.activate(locked);
  tabs.openPage({ id: 'settings' }, { newTab: true });
  expect(pages()).toHaveLength(3);
  for (let count = 0; count < 2; count++) {
    tabs.activate(locked);
    tabs.openPage({ id: 'new-session' });
  }
  expect(pages()).toHaveLength(5);
});
