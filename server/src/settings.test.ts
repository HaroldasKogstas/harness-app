import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { defaultActivityPhrases, defaultKeepGoingPrompt, defaultPromptTemplates, defaultRailLayout, defaultStatusLine } from '@harness/protocol/settings';
import { watchSettings, type SettingsWatcher } from './settings.ts';

let tmp: string;
let watcher: SettingsWatcher | undefined;

const file = (): string => path.join(tmp, 'settings.json');

const inEffect = (port: number, zoom = 110): Record<string, unknown> => ({
  port,
  pipeName: expect.stringMatching(/^\\\\\.\\pipe\\harness-S-1-5-[\d-]+$/),
  claudeFolder: path.join(os.homedir(), '.claude'),
  extensions: {},
  zoom,
  panelZoom: { sidebar: 90, rail: 90, main: 90 },
  mergeTopBar: true,
  tabDesign: 'top-row',
  colorScheme: { on: false, hue: 0, colors: {} },
  grouping: 'project',
  sessionSort: { by: 'activity', direction: 'desc' },
  projectSort: 'name',
  flairs: {},
  sessionsPerProject: 5,
  showArchived: false,
  filterMode: 'both',
  filterActive: false,
  filterUnread: false,
  filterTabs: false,
  sessionDevices: 'all',
  newSessionDevicesOff: [],
  deviceLooks: {},
  listSorts: {},
  defaultTranscriptView: 'normal',
  proseWidth: 'text',
  imagePreviewHeight: 400,
  pictureZoomSpeed: 25,
  pathPreviews: true,
  chatWrap: true,
  fileLinkPrompt: true,
  harnessCommands: true,
  snippetWrap: false,
  snippetLineNumbers: false,
  spellCheck: true,
  screenFacts: false,
  activityPhrases: defaultActivityPhrases,
  spinnerAnimation: 'morph',
  runningDotAnimation: 'morph',
  taskbarAnimation: 'morph',
  glyphWater: true,
  glyphWaterLook: 'waves-2',
  thinkingVideo: 'background',
  thinkingVideoFit: 'fill',
  thinkingVideoBacking: 40,
  thinkingVideoBackingShape: 'box',
  statusLine: defaultStatusLine,
  statusLineRows: 2,
  statusLineLow: true,
  moduleOptions: {},
  moduleSizes: {},
  railLayout: defaultRailLayout,
  scrollBars: {},
  defaultModel: 'last-used',
  defaultEffort: 'last-used',
  defaultPermissionMode: 'last-used',
  autoCompactWindow: 'auto',
  defaultShell: 'powershell',
  riderPath: null,
  keepGoingMinutes: 10,
  keepGoingPrompt: defaultKeepGoingPrompt,
  keepWarmHours: 10,
  keepWarmMinutes: 55,
  promptTemplates: defaultPromptTemplates,
  sessionNames: true,
  sessionNameModel: 'haiku',
  agentSearch: { model: 'sonnet', effort: 'medium' },
  updateCheck: 'day',
  updateCheckAtStart: true,
  extensionSettings: {},
  devices: { enabled: false, name: null, icon: 'desktop', color: null, shares: {}, promptsFromDevices: true, alertsFromDevices: true, agentsReach: true, sync: {}, ownView: {} },
  devicePort: 47810,
});

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-settings-'));
  fs.writeFileSync(file(), JSON.stringify({ port: 51234 }));
});

afterEach(() => {
  watcher?.close();
  watcher = undefined;
  fs.rmSync(tmp, { recursive: true, force: true });
});

function start(): SettingsWatcher {
  watcher = watchSettings(file());
  return watcher;
}

function edit(settings: SettingsWatcher, text: string): Promise<void> {
  return new Promise((resolve) => {
    const unsubscribe = settings.subscribe(() => {
      unsubscribe();
      resolve();
    });
    fs.writeFileSync(file(), text);
  });
}

test('gives the values in effect: the values of settings.json, and the default of each key that it does not give', () => {
  expect(start().current()).toEqual(inEffect(51234));
});

test('a good edit applies the new values', async () => {
  const settings = start();
  expect([settings.current(), settings.notice()]).toEqual([inEffect(51234), null]);

  await edit(settings, JSON.stringify({ port: 51235 }));

  expect([settings.current(), settings.notice()]).toEqual([inEffect(51235), null]);
});

test('a file that is not valid JSON keeps the last good values and gives a notice, and the next good edit clears it', async () => {
  const settings = start();

  await edit(settings, '{ "port": ');
  expect(settings.current()).toEqual(inEffect(51234));
  expect(settings.notice()).toMatch(/^settings\.json has an error, so the Harness keeps the last good settings\. It is not valid JSON/);

  await edit(settings, JSON.stringify({ port: 51236 }));
  expect([settings.current(), settings.notice()]).toEqual([inEffect(51236), null]);
});

test('a value that the schema refuses costs only its own key: the other values stay in effect, the notice names the key, and a change of another key works and keeps the refused value in the file', async () => {
  fs.writeFileSync(file(), JSON.stringify({ port: 51234, zoom: 125, tabDesign: 'a-design-of-an-older-build', sessionsPerProject: 12 }));
  const settings = start();

  expect(settings.current()).toEqual({ ...inEffect(51234, 125), sessionsPerProject: 12 });
  expect(settings.notice()).toMatch(/^settings\.json has a value that this version of the Harness does not accept, so tabDesign uses its default\. All other settings stay in effect\..* tabDesign: /);

  expect(settings.change({ grouping: 'none' })).toBe(true);
  expect(saved()).toEqual({ port: 51234, zoom: 125, tabDesign: 'a-design-of-an-older-build', sessionsPerProject: 12, grouping: 'none' });
  expect(settings.current()).toEqual({ ...inEffect(51234, 125), sessionsPerProject: 12, grouping: 'none' });
  expect(settings.notice()).toMatch(/tabDesign uses its default/);

  expect(settings.change({ zoom: 333 } as never)).toBe(false);
  expect(settings.change({ tabDesign: 'edge' })).toBe(true);
  expect(settings.notice()).toBeNull();
  expect(saved()).toMatchObject({ tabDesign: 'edge' });
});

test('a bad edit gives the time of its edit, and a second bad edit with the same error gives a new time', async () => {
  const settings = start();
  await edit(settings, JSON.stringify({ port: 'high' }));
  const first = settings.noticeAt();
  expect(first).toBe(fs.statSync(file()).mtimeMs);

  await edit(settings, JSON.stringify({ port: 'higher' }));
  expect(settings.notice()).toMatch(/port: /);
  expect(settings.noticeAt()).not.toBe(first);

  await edit(settings, JSON.stringify({ port: 51236 }));
  expect(settings.noticeAt()).toBeNull();
});

test('a file with a byte order mark, as Notepad and Windows PowerShell save it, keeps its values, and a change keeps the other keys', () => {
  fs.writeFileSync(file(), '\uFEFF{ "zoom": 125, "spellCheck": false }');
  watcher = watchSettings(file());

  expect(watcher.notice()).toBeNull();
  expect(watcher.current()).toMatchObject({ zoom: 125, spellCheck: false });
  expect(watcher.change({ zoom: 150 })).toBe(true);
  expect(JSON.parse(fs.readFileSync(file(), 'utf8'))).toEqual({ zoom: 150, spellCheck: false });
});

test('ignores a key that it does not know', async () => {
  const settings = start();

  await edit(settings, JSON.stringify({ port: 51235, keyOfANewerBuild: true }));

  expect([settings.current(), settings.notice()]).toEqual([inEffect(51235), null]);
});

const saved = (): unknown => JSON.parse(fs.readFileSync(file(), 'utf8'));

test('a change writes settings.json, keeps the keys that it does not know, and tells the listeners at once', () => {
  fs.writeFileSync(file(), JSON.stringify({ port: 51234, keyOfANewerBuild: true }));
  const settings = start();
  let told = 0;
  settings.subscribe(() => told++);

  expect(settings.change({ zoom: 125 })).toBe(true);

  expect([settings.current(), told]).toEqual([inEffect(51234, 125), 1]);
  expect(saved()).toEqual({ port: 51234, keyOfANewerBuild: true, zoom: 125 });
});

test('a change is written again when Windows refuses the rename for a moment, as when another process reads settings.json', () => {
  fs.writeFileSync(file(), JSON.stringify({ port: 51234 }));
  const settings = start();
  const rename = fs.renameSync;
  let refused = 0;
  const spy = vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
    if (refused < 3) {
      refused++;
      throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
    }
    rename(from, to);
  });
  try {
    expect(settings.change({ zoom: 125 })).toBe(true);
  } finally {
    spy.mockRestore();
  }
  expect([refused, saved()]).toEqual([3, { port: 51234, zoom: 125 }]);
});

test('a change that Windows does not let the Harness write gives a notice and changes nothing, and the next good change clears the notice', () => {
  watcher = watchSettings(file());
  const write = vi.spyOn(fs, 'writeFileSync').mockImplementationOnce(() => {
    throw new Error('EPERM: made-up refusal');
  });

  expect(watcher.change({ zoom: 150 })).toBe(false);
  expect(watcher.current().zoom).toBe(110);
  expect(watcher.notice()).toBe('The Harness cannot write settings.json, so the change is lost: EPERM: made-up refusal');
  write.mockRestore();
  expect(watcher.change({ zoom: 150 })).toBe(true);
  expect(watcher.notice()).toBeNull();
});

test('a reset removes the key, so settings.json holds only the values that you set', () => {
  fs.writeFileSync(file(), JSON.stringify({ port: 51234, zoom: 125 }));
  const settings = start();

  settings.change({ zoom: undefined });

  expect([settings.current(), saved()]).toEqual([inEffect(51234), { port: 51234 }]);
});

test('a change makes settings.json when it is missing', () => {
  fs.rmSync(file());
  const settings = start();

  settings.change({ zoom: 90 });

  expect([settings.current(), saved()]).toEqual([inEffect(47800, 90), { zoom: 90 }]);
});

test('a change never writes over a bad edit', async () => {
  const settings = start();
  await edit(settings, '{ "port": ');

  expect(settings.change({ zoom: 125 })).toBe(false);

  expect(fs.readFileSync(file(), 'utf8')).toBe('{ "port": ');
  expect(settings.current()).toEqual(inEffect(51234));
});

test('a pick stays in settings.json also when it equals the default of today, so a later default does not change it; only a reset removes the key', () => {
  fs.writeFileSync(file(), JSON.stringify({ port: 51234, sessionsPerProject: 10, flairs: { device: true } }));
  const settings = start();

  settings.change({ sessionsPerProject: 5, flairs: {}, grouping: 'none', sessionSort: { by: 'name', direction: 'asc' } });

  expect(saved()).toEqual({ port: 51234, sessionsPerProject: 5, flairs: {}, grouping: 'none', sessionSort: { by: 'name', direction: 'asc' } });
  expect(settings.current()).toMatchObject({ sessionsPerProject: 5, flairs: {}, grouping: 'none' });
  settings.change({ sessionsPerProject: undefined, flairs: undefined, defaultShell: 'powershell', sessionSort: { by: 'activity', direction: 'desc' } });
  expect(saved()).toEqual({ port: 51234, grouping: 'none', defaultShell: 'powershell', sessionSort: { by: 'activity', direction: 'desc' } });
});
