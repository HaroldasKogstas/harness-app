import { afterEach, expect, test, vi } from 'vitest';
import type { PaneState, RailState, ServerMessage } from '@harness/protocol';
import type { OwnValues } from '@harness/protocol/own-view';
import { defaultSettings, pageSettings, type PageSettings } from '@harness/protocol/settings';
import { emptyTerminals } from '@harness/protocol/terminals';
import { z } from 'zod';
import { createOwnView, placeLimit, placesKey, viewKey, type OwnParent, type OwnStorage, type OwnView } from './ownView.ts';

type Snapshot = Extract<ServerMessage, { type: 'snapshot' }>;

const rail: RailState = { hidden: false, collapsed: [], width: 400, sidebarWidth: 300, sidebarHidden: false, statusHidden: false, pageHidden: true, parts: ['info'], partsInLayout: true, columns: [], overlayWidth: null, heights: {} };

const settingsWith = (change: Partial<PageSettings>): PageSettings => ({ ...pageSettings(defaultSettings), ...change });

const snapshot = (change: Partial<Snapshot> = {}): Snapshot => ({ type: 'snapshot', sessions: [], settings: settingsWith({}), settingsPicked: [], rail, terminals: emptyTerminals, projectViews: {}, projectGroups: [], panes: {}, zoom: 110, statusLine: [], spellCheck: true, ...change }) as Snapshot;

const pane = (name: string): PaneState => ({ pane: name, width: null, fill: false, states: {} });

function memory(): OwnStorage & { read(key: string): unknown } {
  const kept = new Map<string, string>();
  return { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value), read: (key) => JSON.parse(kept.get(key) ?? 'null') };
}

function heard(view: OwnView): ServerMessage[] {
  const messages: ServerMessage[] = [];
  view.listen((message) => messages.push(message));
  return messages;
}

const last = <T extends ServerMessage['type']>(messages: ServerMessage[], type: T): Extract<ServerMessage, { type: T }> | undefined => messages.filter((message): message is Extract<ServerMessage, { type: T }> => message.type === type).at(-1);

function framed(): { view: OwnView; sent: OwnValues[]; messages: ServerMessage[]; host(groups: string[], values: unknown): void } {
  const sent: OwnValues[] = [];
  let listener: Parameters<OwnParent['onView']>[0] = () => {};
  const view = createOwnView(memory(), { sendView: (values) => void sent.push(values), onView: (next) => (listener = next) });
  return { view, sent, messages: heard(view), host: (groups, values) => listener(groups, values) };
}

afterEach(() => vi.useRealTimers());

test('the phone copies the view of the PC one time, and after that a change of one never changes the other', () => {
  const storage = memory();
  const view = createOwnView(storage, null);
  const messages = heard(view);
  const first = view.incoming(snapshot({ settings: settingsWith({ tabDesign: 'edge', defaultModel: 'opus' }) })) as Snapshot;
  expect([first.settings.tabDesign, first.rail.sidebarWidth]).toEqual(['edge', 300]);
  const later = view.incoming({ type: 'settings', settings: settingsWith({ tabDesign: 'classic', defaultModel: 'haiku' }) });
  expect(later.type === 'settings' && [later.settings.tabDesign, later.settings.defaultModel]).toEqual(['edge', 'haiku']);
  expect(view.intercept({ type: 'rail', sidebarWidth: 220, sidebarHidden: true })).toEqual([{ type: 'rail', sidebarHidden: true }]);
  expect(last(messages, 'rail')?.rail.sidebarWidth).toBe(220);
  expect(view.intercept({ type: 'settings-change', key: 'defaultModel', value: 'opus' })).toHaveLength(1);
  const again = createOwnView(storage, null).incoming(snapshot({ rail: { ...rail, sidebarWidth: 500 } })) as Snapshot;
  expect([again.settings.tabDesign, again.rail.sidebarWidth]).toEqual(['edge', 220]);
});

test('a switch that is off on the phone follows the PC and sends the changes to it, and the switch itself stays on the phone', () => {
  const storage = memory();
  const view = createOwnView(storage, null);
  const messages = heard(view);
  const { settings } = view.incoming(snapshot()) as Snapshot;
  view.intercept({ type: 'rail', width: 250 });
  expect(view.intercept({ type: 'settings-change', key: 'devices', value: { ...settings.devices, ownView: { panels: false } } })).toEqual([]);
  expect(last(messages, 'rail')?.rail.width).toBe(400);
  expect(last(messages, 'settings')?.settings.devices.ownView).toEqual({ panels: false });
  expect(view.intercept({ type: 'rail', width: 260 })).toEqual([{ type: 'rail', width: 260 }]);
  expect(view.intercept({ type: 'terminal-pane', sessionId: 's1', open: true })).toHaveLength(1);
  expect(storage.read(viewKey)).toMatchObject({ switches: { panels: false }, values: { 'rail.width': 250 } });
});

test('a frame shows the view of its PC, and with no view from the PC it changes nothing', () => {
  const { view, sent, messages, host } = framed();
  expect((view.incoming(snapshot({ settings: settingsWith({ tabDesign: 'edge' }) })) as Snapshot).settings.tabDesign).toBe('edge');
  expect(view.intercept({ type: 'rail', width: 260 })).toEqual([{ type: 'rail', width: 260 }]);
  host(['panels', 'look', 'unknown'], { tabDesign: 'classic', 'rail.width': 333, defaultModel: 'haiku' });
  expect(last(messages, 'settings')?.settings).toMatchObject({ tabDesign: 'classic', defaultModel: defaultSettings.defaultModel });
  expect(last(messages, 'rail')?.rail.width).toBe(333);
  expect(view.intercept({ type: 'rail', width: 260 })).toEqual([]);
  expect(view.intercept({ type: 'rail', overlayWidth: 260 })).toEqual([{ type: 'rail', overlayWidth: 260 }]);
  expect(sent).toEqual([{ 'rail.width': 260 }]);
});

test('a change in a frame shows at once, an older answer of the PC does not undo it, and a refused change goes back', () => {
  vi.useFakeTimers();
  const { view, messages, host } = framed();
  view.incoming(snapshot());
  host(['panels'], { 'rail.width': 300 });
  view.intercept({ type: 'rail', width: 310 });
  view.intercept({ type: 'rail', width: 320 });
  expect(last(messages, 'rail')?.rail.width).toBe(320);
  host(['panels'], { 'rail.width': 310 });
  expect(last(messages, 'rail')?.rail.width).toBe(320);
  host(['panels'], { 'rail.width': 320 });
  host(['panels'], { 'rail.width': 350 });
  expect(last(messages, 'rail')?.rail.width).toBe(350);
  view.intercept({ type: 'rail', width: 360 });
  vi.advanceTimersByTime(4000);
  expect(last(messages, 'rail')?.rail.width).toBe(350);
});

test('the panels of a Session and the folds of the Sidebar start as on the PC and then stay on this Device', () => {
  const storage = memory();
  const view = createOwnView(storage, null);
  const messages = heard(view);
  const terminal = (id: string, sessionId: string) => ({ id, sessionId, shell: 'cmd' as const, folder: 'C:\\work\\demo', name: 'cmd', code: null, asleep: false });
  const first = view.incoming(snapshot({ terminals: { ...emptyTerminals, open: ['s1'], terminals: [terminal('t1', 's1')] }, projectViews: { 'C:\\work\\demo': { collapsed: true, more: false, position: 2 } }, projectGroups: [{ id: 'g', name: 'Games', folded: true }], panes: { s1: pane('diff') } })) as Snapshot;
  expect([first.terminals.open, first.panes?.s1?.pane, first.projectViews['C:\\work\\demo'], first.projectGroups?.[0]?.folded]).toEqual([['s1'], 'diff', { collapsed: true, more: false, position: 2 }, true]);
  expect(view.intercept({ type: 'pane', sessionId: 's1', pane: null })).toEqual([]);
  expect(last(messages, 'pane')?.state.pane).toBeNull();
  const changed = view.incoming({ type: 'pane', sessionId: 's1', state: pane('files') });
  expect(changed.type === 'pane' && changed.state.pane).toBeNull();
  expect(view.intercept({ type: 'project-view', project: 'C:\\work\\demo', collapsed: false })).toEqual([]);
  expect(last(messages, 'project-views')?.views['C:\\work\\demo']).toEqual({ collapsed: false, more: false, position: 2 });
  expect(view.intercept({ type: 'project-group', action: { do: 'fold', id: 'g', folded: false } })).toEqual([]);
  expect(last(messages, 'project-groups')?.groups[0]?.folded).toBe(false);
  expect(view.intercept({ type: 'terminal-new', sessionId: 'tab:x', cols: 80, rows: 24 })).toHaveLength(1);
  view.incoming({ type: 'terminals', terminals: { ...emptyTerminals, open: [], terminals: [terminal('t1', 's1'), terminal('t2', 'tab:x')] } });
  const moved = view.incoming({ type: 'terminals', terminals: { ...emptyTerminals, open: [], terminals: [terminal('t2', 's2')] } });
  expect(moved.type === 'terminals' && moved.terminals.open).toEqual(['s2']);
});

test('the places of this Device keep the newest entries only', () => {
  const storage = memory();
  const view = createOwnView(storage, null);
  view.incoming(snapshot());
  for (let index = 0; index < placeLimit + 5; index++) view.intercept({ type: 'pane', sessionId: `s${index}`, pane: 'diff' });
  const { entries } = storage.read(placesKey) as { entries: Array<[string, unknown]> };
  expect([entries.length, entries[0]?.[0], entries.at(-1)?.[0]]).toEqual([placeLimit, 'pane:s5', `pane:s${placeLimit + 4}`]);
});

test('the panel of an incognito Session stays in the memory of the page and never goes into its storage', () => {
  const storage = memory();
  const view = createOwnView(storage, null);
  const sessions = [{ sessionId: 's1', incognito: true }, { sessionId: 's2' }] as unknown as Snapshot['sessions'];
  view.incoming(snapshot({ sessions }));
  for (const sessionId of ['s1', 's2']) view.intercept({ type: 'pane', sessionId, pane: 'diff' });
  expect((view.incoming(snapshot({ sessions })) as Snapshot).panes?.s1?.pane).toBe('diff');
  expect((storage.read(placesKey) as { entries: Array<[string, unknown]> }).entries.map(([id]) => id)).toEqual(['pane:s2']);
});

test('a bottom panel with no Terminal left is closed when the remote window loads again', () => {
  const storage = memory();
  const terminal = { id: 't1', sessionId: 's1', shell: 'cmd' as const, folder: 'C:\\work\\demo', name: 'cmd', code: null, asleep: false };
  const terminals = { ...emptyTerminals, terminals: [terminal] };
  const view = createOwnView(storage, null);
  view.incoming(snapshot({ terminals }));
  view.intercept({ type: 'terminal-pane', sessionId: 's1', open: true });
  expect((createOwnView(storage, null).incoming(snapshot({ terminals })) as Snapshot).terminals.open).toEqual(['s1']);
  expect((createOwnView(storage, null).incoming(snapshot()) as Snapshot).terminals.open).toEqual([]);
});

test('a remote window with no Settings share keeps the status line that the PC sends', () => {
  const view = createOwnView(memory(), null);
  const messages = heard(view);
  const layout = [['core.model']] as unknown as Snapshot['statusLine'];
  const shares = { settings: false, terminal: true } as unknown as NonNullable<Snapshot['remote']>['shares'];
  const first = view.incoming(snapshot({ statusLine: layout, spellCheck: false, remote: { shares } as Snapshot['remote'] })) as Snapshot;
  expect([first.statusLine, first.spellCheck]).toEqual([layout, false]);
  view.incoming({ type: 'status-line', layout });
  view.intercept({ type: 'pane', sessionId: 's1', pane: 'diff' });
  expect(messages.filter((message) => message.type === 'status-line' || message.type === 'spell-check')).toEqual([]);
});

test('the Transcript view of a Session starts as on the PC, and a later pick on the PC does not change it here', () => {
  const view = createOwnView(memory(), null);
  const chat = (id: number, sessionId: string, seen: string): void => {
    view.intercept({ type: 'chat-open', chat: id, sessionId });
    view.incoming({ type: 'chat', chat: id, view: seen, width: 'normal', rows: [], order: [], header: null, live: null, focus: null } as unknown as ServerMessage);
    view.intercept({ type: 'chat-close', chat: id });
  };
  const opened = (sessionId: string): unknown => view.intercept({ type: 'chat-open', chat: 9, sessionId })[0];
  view.incoming(snapshot({ settings: settingsWith({ defaultTranscriptView: 'normal' }) }));
  chat(1, 's1', 'normal');
  chat(2, 's2', 'verbose');
  expect([opened('s1'), opened('s2')]).toEqual([expect.objectContaining({ own: true, view: 'normal' }), expect.objectContaining({ own: true, view: 'verbose' })]);
  view.incoming({ type: 'settings', settings: settingsWith({ defaultTranscriptView: 'thinking' }) });
  expect([opened('s1'), opened('s2')]).toEqual([expect.objectContaining({ view: 'thinking' }), expect.objectContaining({ view: 'verbose' })]);
});

test('the filters that an older build kept and that do not fit this build give way to the filters of the PC', () => {
  const storage = memory();
  const before = createOwnView(storage, null);
  before.incoming(snapshot());
  before.intercept({ type: 'ext-call', call: 1, extension: 'search', action: 'remember', input: { sort: 'name' } });
  const view = createOwnView(storage, null);
  view.learn('search', { last: { schema: z.object({ sort: z.string(), date: z.string() }).nullable() } });
  view.incoming(snapshot());
  view.intercept({ type: 'ext-watch', watch: 1, extension: 'search', data: 'last' });
  expect(view.incoming({ type: 'ext-data', watch: 1, value: null })).toMatchObject({ value: null });
  view.intercept({ type: 'ext-call', call: 2, extension: 'search', action: 'remember', input: { sort: 'name', date: 'all' } });
  expect(view.incoming({ type: 'ext-data', watch: 1, value: null })).toMatchObject({ value: { sort: 'name', date: 'all' } });
});

test('many Sessions do not push out the fold of a Project', () => {
  const view = createOwnView(memory(), null);
  view.incoming(snapshot());
  view.intercept({ type: 'project-view', project: 'C:\\work\\demo', collapsed: true });
  for (let index = 0; index < placeLimit + 5; index++) view.intercept({ type: 'pane', sessionId: `s${index}`, pane: 'diff' });
  expect((view.incoming(snapshot()) as Snapshot).projectViews['C:\\work\\demo']?.collapsed).toBe(true);
});

test('a storage that takes no value keeps each change until the page closes', () => {
  const view = createOwnView({ getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } }, null);
  view.incoming(snapshot());
  view.intercept({ type: 'pane', sessionId: 's1', pane: 'diff' });
  view.intercept({ type: 'project-view', project: 'C:\\work\\demo', collapsed: true });
  view.intercept({ type: 'rail', width: 250 });
  const again = view.incoming(snapshot()) as Snapshot;
  expect([again.panes?.s1?.pane, again.projectViews['C:\\work\\demo']?.collapsed, again.rail.width]).toEqual(['diff', true, 250]);
});

test('the filters of a page and the Git page stay on this Device, and the parts of a Repo that the PC reads go to the PC', async () => {
  const view = createOwnView(memory(), null);
  const messages = heard(view);
  view.incoming(snapshot());
  const watch = (id: number, extension: string, data: string, sessionId?: string) => view.intercept({ type: 'ext-watch', watch: id, extension, data, sessionId });
  watch(1, 'search', 'last');
  watch(2, 'git', 'view', 'repo');
  watch(3, 'git', 'layout');
  view.incoming({ type: 'ext-data', watch: 1, value: null });
  view.incoming({ type: 'ext-data', watch: 2, value: { view: 'commits', detailsTab: 'commit', solo: [] } });
  view.incoming({ type: 'ext-data', watch: 3, value: { sidebar: 200, details: null, side: null, columns: {}, panes: {} } });
  const data = (id: number): unknown => messages.filter((message) => message.type === 'ext-data' && message.watch === id).map((message) => (message.type === 'ext-data' ? message.value : null)).at(-1);
  expect(view.intercept({ type: 'ext-call', call: 7, extension: 'search', action: 'remember', input: { sort: 'name' } })).toEqual([]);
  expect(data(1)).toEqual({ sort: 'name' });
  await Promise.resolve();
  expect(last(messages, 'ext-result')).toEqual({ type: 'ext-result', call: 7, output: {} });
  expect(view.intercept({ type: 'ext-call', call: 8, extension: 'git', action: 'setView', input: { repo: 'repo', patch: { detailsTab: 'tree', solo: ['main'] } } })).toEqual([{ type: 'ext-call', call: 8, extension: 'git', action: 'setView', input: { repo: 'repo', patch: { solo: ['main'] } } }]);
  expect(data(2)).toEqual({ view: 'commits', detailsTab: 'tree', solo: [] });
  expect(view.intercept({ type: 'ext-call', call: 9, extension: 'git', action: 'setLayout', input: { sidebar: 260 } })).toEqual([]);
  expect(data(3)).toMatchObject({ sidebar: 260 });
});
