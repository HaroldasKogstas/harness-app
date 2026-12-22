import { expect, test } from 'vitest';
import type { RailState } from './index.ts';
import { changeMessages, checkedOwn, gitLayoutAfter, gitLayoutCalls, overlayPicked, overlayRail, overlaySettings, ownChange, ownGroupOf, ownGroups, ownGroupsOf, ownItems, ownSwitches, ownValuesOf, type GitLayout } from './own-view.ts';
import { defaultSettings, pageSettings, type PageSettings } from './settings.ts';
import { settingClasses } from './settings-copy.ts';

const rail: RailState = { hidden: false, collapsed: [], width: 400, sidebarWidth: 300, sidebarHidden: false, statusHidden: false, pageHidden: true, parts: ['info'], partsInLayout: true, columns: [], overlayWidth: null, heights: {} };

const layout: GitLayout = { sidebar: 200, details: null, side: null, columns: { author: 90 }, panes: { diff: 300 } };

const settingsWith = (change: Partial<PageSettings>): PageSettings => ({ ...pageSettings(defaultSettings), ...change });

const everything = [...ownGroups];

const all = (_id: string): boolean => true;

const inGroups = (...groups: string[]) => (id: string): boolean => ownItems.some((item) => item.id === id && groups.includes(item.group));

test('only the settings that the server or the work needs stay shared', () => {
  const shared = (Object.keys(settingClasses) as Array<keyof typeof settingClasses>).filter((key) => ['look', 'zoom', 'sidebar', 'chat', 'rail'].includes(settingClasses[key]) && ownGroupOf(key) === null);
  expect(shared.sort()).toEqual(['defaultTranscriptView', 'fileLinkPrompt']);
  expect(ownGroupOf('screenFacts')).toBe('look');
  for (const key of ['devices', 'extensions', 'defaultModel', 'defaultPermissionMode', 'promptTemplates', 'keepGoingPrompt', 'updateCheck', 'port'] as const) expect(ownGroupOf(key)).toBeNull();
  const ids = ownItems.map((item) => item.id);
  expect(ids).toContain('extensionSettings.pulse-line.lines');
  expect(ids).toContain('extensionSettings.git.diffLayout');
  for (const id of ['extensionSettings.git.autoFetch', 'extensionSettings.git.commitOrder', 'extensionSettings.inbox.volume', 'extensionSettings.stats.monthlyPlanFee', 'rail.sidebarHidden']) expect(ids).not.toContain(id);
});

test('a missing switch means own, and only the switches that are off are kept', () => {
  expect(ownGroupsOf({})).toEqual(everything);
  expect(ownGroupsOf({ panels: false, git: true, later: false })).toEqual(['look', 'zoom', 'sidebar', 'chat', 'git']);
  expect(ownSwitches(['look', 'zoom', 'sidebar', 'chat', 'git'])).toEqual({ panels: false });
});

test('the check drops each key that is no view key, that its group does not hold, or that does not parse', () => {
  const raw = { zoom: 125, tabDesign: 'from-the-future', newKeyOfALaterVersion: 1, 'rail.width': 500, 'rail.sidebarHidden': true, 'rail.heights': { info: 'tall' }, railTree: null, defaultPermissionMode: 'bypassPermissions', riderPath: 'C:\\work\\demo\\tool.exe', devices: { enabled: true }, extensionSettings: {}, 'extensionSettings.git.autoFetch': true, 'extensionSettings.git.externalDiffTools': [], 'extensionSettings.git.layout': 'side-by-side', 'terminal.height': 'high' };
  expect(checkedOwn(raw, everything)).toEqual({ zoom: 125, 'rail.width': 500, railTree: null, 'extensionSettings.git.layout': 'side-by-side' });
  expect(checkedOwn(raw, ['git'])).toEqual({ 'extensionSettings.git.layout': 'side-by-side' });
  expect(checkedOwn('text', everything)).toEqual({});
});

test('the overlay puts the own view over the values of the host and keeps its behavior keys and its Sidebar flag', () => {
  const viewer = ownValuesOf({ settings: settingsWith({ tabDesign: 'edge', statusLine: ['a'], extensionSettings: { git: { layout: 'side-by-side', autoFetch: false } } }), rail: { ...rail, width: 250, hidden: true, statusHidden: true, sidebarHidden: true }, terminals: { height: 180, fill: false }, layout }, everything);
  const host = settingsWith({ tabDesign: 'classic', railTree: { kind: 'leaf', id: 'info' } as never, defaultModel: 'opus', extensionSettings: { git: { layout: 'top-bottom', diffFontSize: 20, autoFetch: true }, inbox: { volume: 30 } } });
  const shown = overlaySettings(host, viewer);
  expect([shown.tabDesign, shown.statusLine, shown.railTree, shown.defaultModel]).toEqual(['edge', ['a'], undefined, 'opus']);
  expect(shown.extensionSettings).toEqual({ git: { layout: 'side-by-side', autoFetch: true }, inbox: { volume: 30 } });
  expect(overlayRail(rail, viewer)).toEqual({ ...rail, width: 250, hidden: true, statusHidden: true });
  expect(overlayPicked(['tabDesign', 'defaultModel', 'railTree'], viewer).sort()).toEqual(['defaultModel', 'statusLine', 'tabDesign']);
  expect(overlaySettings(host, checkedOwn(viewer, ['look'])).railTree).toEqual({ kind: 'leaf', id: 'info' });
});

test('a change of the extension settings splits: the own keys leave, and the host gets the rest with its own values of those keys', () => {
  const host = settingsWith({ extensionSettings: { git: { layout: 'top-bottom', autoFetch: true }, inbox: { volume: 30 } } });
  const shown = settingsWith({ extensionSettings: { git: { layout: 'side-by-side', diffFontSize: 16, autoFetch: true }, inbox: { volume: 30 } } });
  const change = (extensionSettings: PageSettings['extensionSettings'], owns = all) => ownChange({ type: 'settings-change', key: 'extensionSettings', value: extensionSettings }, owns, shown, host);
  expect(change({ ...shown.extensionSettings, git: { layout: 'side-by-side', autoFetch: true } }, inGroups(...everything))).toEqual({ values: { 'extensionSettings.git.diffFontSize': null }, rest: null });
  expect(change({ git: { layout: 'top-bottom', diffFontSize: 16, autoFetch: false }, inbox: { volume: 80 }, 'pulse-line': { lines: 'all' } }, inGroups(...everything))).toEqual({
    values: { 'extensionSettings.git.layout': 'top-bottom', 'extensionSettings.pulse-line.lines': 'all' },
    rest: { type: 'settings-change', key: 'extensionSettings', value: { git: { layout: 'top-bottom', autoFetch: false }, inbox: { volume: 80 } } },
  });
  expect(change({ ...shown.extensionSettings, inbox: { volume: 80 } }, inGroups('git'))?.rest).toEqual({ type: 'settings-change', key: 'extensionSettings', value: { git: { layout: 'top-bottom', autoFetch: true }, inbox: { volume: 80 } } });
});

test('a rail change keeps the Sidebar flag for the host, and other messages are no view change', () => {
  const settings = settingsWith({});
  expect(ownChange({ type: 'rail', hidden: true, sidebarHidden: false, collapsed: ['info'], width: null }, inGroups('panels'), settings, settings)).toEqual({ values: { 'rail.hidden': true, 'rail.collapsed': ['info'], 'rail.width': null }, rest: { type: 'rail', sidebarHidden: false } });
  expect(ownChange({ type: 'rail', sidebarHidden: true }, inGroups('panels'), settings, settings)).toBeNull();
  expect(ownChange({ type: 'rail', width: 300 }, inGroups('look'), settings, settings)).toBeNull();
  expect(ownChange({ type: 'terminal-layout', height: 200 }, inGroups('panels'), settings, settings)).toEqual({ values: { 'terminal.height': 200 }, rest: null });
  expect(ownChange({ type: 'settings-change', key: 'railTree' }, inGroups('panels'), settings, settings)).toEqual({ values: { railTree: null }, rest: null });
  expect(ownChange({ type: 'settings-change', key: 'defaultModel', value: 'opus' }, inGroups(...everything), settings, settings)).toBeNull();
  expect(ownChange({ type: 'zoom', step: 'in' }, inGroups('zoom'), settings, settings)).toEqual({ values: { zoom: 125 }, rest: null });
  expect(ownChange({ type: 'stop', sessionId: 's' }, all, settings, settings)).toBeNull();
});

test('a checked change becomes the messages of the viewer, with one message for all extension settings', () => {
  const values = checkedOwn({ tabDesign: 'edge', railTree: null, 'rail.width': 320, 'rail.partsInLayout': false, 'terminal.fill': true, 'extensionSettings.git.diffFontSize': 15, 'extensionSettings.pulse-line.lines': null }, everything);
  expect(changeMessages(values, { git: { autoFetch: false }, 'pulse-line': { lines: 'all' } })).toEqual([
    { type: 'settings-change', key: 'tabDesign', value: 'edge' },
    { type: 'settings-change', key: 'railTree' },
    { type: 'settings-change', key: 'extensionSettings', value: { git: { autoFetch: false, diffFontSize: 15 } } },
    { type: 'rail', width: 320 },
    { type: 'terminal-layout', fill: true },
  ]);
  expect(changeMessages({}, { git: { autoFetch: false } })).toEqual([]);
});

test('a change of the Git page layout gives the next layout and the smallest calls', () => {
  const wider = gitLayoutAfter(layout, 'setLayout', { sidebar: 260 });
  expect(wider).toEqual({ ...layout, sidebar: 260 });
  expect(gitLayoutCalls(layout, wider as GitLayout)).toEqual([{ action: 'setLayout', input: { sidebar: 260, details: null, side: null, columns: { author: 90 } } }]);
  const closed = gitLayoutAfter(layout, 'setPane', { key: 'diff', size: null });
  expect(closed).toEqual({ ...layout, panes: {} });
  expect(gitLayoutCalls(layout, closed as GitLayout)).toEqual([{ action: 'setPane', input: { key: 'diff', size: null } }]);
  expect(gitLayoutAfter(layout, 'setLayout', { sidebar: 'wide' })).toBeNull();
});
