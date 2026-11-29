import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { gitPreset, railOfPages } from '@harness/protocol/tabs';
import { migrations } from './migrations.ts';
import { openSideStore, type SideStore } from './side-store.ts';
import { openTabs } from './tabs.ts';
import { hideGitStatusOnce, openWindowPresets } from './window-presets.ts';

let tmp: string;
let store: SideStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-presets-'));
  store = openSideStore(tmp, migrations);
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const olderGit = { ...gitPreset.state, panels: { sidebarHidden: true, railHidden: false } };

test('the git preset hides the panels, a stored git preset from before gets the hidden status line one time and keeps its rail of a Session, and its page rail reads as hidden', () => {
  expect(openWindowPresets(store.db).get('git')?.state.panels).toEqual({ sidebarHidden: true, railHidden: true, statusHidden: true, pageRailHidden: true });

  store.db.prepare('UPDATE window_presets SET state = ?, icon = NULL WHERE id = ?').run(JSON.stringify(olderGit), 'git');
  expect(openWindowPresets(store.db).get('git')?.state.panels).toEqual({ sidebarHidden: true, railHidden: false, statusHidden: true, pageRailHidden: true });

  const presets = openWindowPresets(store.db);
  presets.save('Harness - Git', { ...gitPreset.state, panels: { sidebarHidden: true, railHidden: false, statusHidden: false, pageRailHidden: false } }, 'git');
  expect(openWindowPresets(store.db).get('git')?.state.panels).toEqual({ sidebarHidden: true, railHidden: false, statusHidden: false, pageRailHidden: false });
});

test('a stored window of the git preset from before hides the status line one time, another window keeps its panels, and a later choice stays', () => {
  openWindowPresets(store.db);
  const tabs = openTabs(store.db);
  const git = tabs.openPreset({ ...gitPreset, state: { ...gitPreset.state, panels: { sidebarHidden: true, railHidden: false, statusHidden: false, pageRailHidden: true } } });
  const other = tabs.newWindow();
  store.db.exec('UPDATE tab_windows SET status_hidden = NULL, page_rail_hidden = NULL');
  store.db.exec("UPDATE window_presets SET icon = NULL WHERE id = 'git'");

  hideGitStatusOnce(store.db);
  const again = openTabs(store.db);
  expect(again.panels(git)).toEqual({ sidebarHidden: true, railHidden: false, statusHidden: true, pageRailHidden: true });
  expect(again.panels(other)).toEqual({ sidebarHidden: false, railHidden: false, statusHidden: false, pageRailHidden: true });

  again.setPanels(git, { statusHidden: false, pageRailHidden: false });
  expect(openTabs(store.db).panels(git)).toEqual({ sidebarHidden: true, railHidden: false, statusHidden: false, pageRailHidden: false });
});

test('after the one-time change, an older build that saves the git preset or a git window again keeps its shown status line', () => {
  store.db.prepare('UPDATE window_presets SET state = ?, icon = NULL WHERE id = ?').run(JSON.stringify(olderGit), 'git');
  hideGitStatusOnce(store.db);
  expect(openWindowPresets(store.db).get('git')?.state.panels.statusHidden).toBe(true);

  store.db.prepare('UPDATE window_presets SET state = ? WHERE id = ?').run(JSON.stringify(olderGit), 'git');
  const git = openTabs(store.db).openPreset(gitPreset);
  store.db.exec('UPDATE tab_windows SET status_hidden = NULL');

  hideGitStatusOnce(store.db);
  expect(openWindowPresets(store.db).get('git')?.state.panels.statusHidden).toBe(false);
  expect(openTabs(store.db).panels(git).statusHidden).toBe(false);
});

test('the rail follows its page state while every Tab group shows a page, and the state of a Session while a group shows a Session, the New Session form, or a Terminal Tab', () => {
  const page = { sessionId: null, page: { id: 'settings' } };
  const session = { sessionId: 's', page: null };
  const form = { sessionId: null, page: { id: 'new-session' } };
  const terminal = { sessionId: null, page: { id: 'terminal', state: {} } };
  expect(railOfPages([page])).toBe(true);
  expect(railOfPages([page, { sessionId: null, page: { id: 'git.main' } }])).toBe(true);
  expect(railOfPages([session])).toBe(false);
  expect(railOfPages([form])).toBe(false);
  expect(railOfPages([terminal])).toBe(false);
  expect(railOfPages([page, session])).toBe(false);
  expect(railOfPages([])).toBe(false);
});
