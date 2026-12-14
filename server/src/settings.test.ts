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
  listSorts: {},
  defaultTranscriptView: 'normal',
  proseWidth: 'text',
  imagePreviewHeight: 400,
  pathPreviews: true,
  chatWrap: true,
  fileLinkPrompt: true,
  harnessCommands: true,
  snippetWrap: false,
  snippetLineNumbers: false,
  spellCheck: true,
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
  moduleOptions: {},
  moduleSizes: {},
  railLayout: defaultRailLayout,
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

test('a bad edit keeps the last good values and gives a notice, and the next good edit clears it', async () => {
  const settings = start();

  await edit(settings, JSON.stringify({ port: 'high' }));
  expect(settings.current()).toEqual(inEffect(51234));
  expect(settings.notice()).toMatch(/^settings\.json has an error, so the Harness keeps the last good settings\. port: /);

  await edit(settings, '{ "port": ');
  expect(settings.current()).toEqual(inEffect(51234));
  expect(settings.notice()).toMatch(/not valid JSON/);

  await edit(settings, JSON.stringify({ port: 51236 }));
  expect([settings.current(), settings.notice()]).toEqual([inEffect(51236), null]);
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

test('a change to the default value removes the key, so settings.json holds only the values that you changed', () => {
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

test('a change to a value equal to the default removes the key, and a value off the default stays', () => {
  fs.writeFileSync(file(), JSON.stringify({ port: 51234, sessionsPerProject: 10, flairs: { device: true } }));
  const settings = start();

  settings.change({ sessionsPerProject: 5, flairs: {}, grouping: 'none', sessionSort: { by: 'name', direction: 'asc' } });

  expect(saved()).toEqual({ port: 51234, grouping: 'none', sessionSort: { by: 'name', direction: 'asc' } });
  expect(settings.current()).toMatchObject({ sessionsPerProject: 5, flairs: {}, grouping: 'none' });
  settings.change({ sessionsPerProject: 'all', defaultShell: 'git-bash', sessionSort: { by: 'activity', direction: 'desc' } });
  expect(saved()).toEqual({ port: 51234, grouping: 'none', sessionsPerProject: 'all', defaultShell: 'git-bash' });
});
