import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { agentsVideoOn, defaultActivityPhrases, defaultKeepGoingPrompt, defaultPromptTemplates, defaultRail, defaultRailLayout, defaultStatusLine, Settings, settingsFrom, stepPanelZoom, stepZoom, zoomFactor } from './settings.ts';

test('gives the default of each key that settings.json does not give', () => {
  expect(Settings.parse({})).toEqual({
    port: 47800,
    extensions: {},
    zoom: 110,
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
});

test('the Agents running video follows the Thinking video while settings.json gives no value, and a value of the user wins', () => {
  expect(Settings.parse({}).agentsVideo).toBeUndefined();
  expect(agentsVideoOn(Settings.parse({}))).toBe(true);
  expect(agentsVideoOn(Settings.parse({ thinkingVideo: 'off' }))).toBe(false);
  expect(agentsVideoOn(Settings.parse({ thinkingVideo: 'block' }))).toBe(true);
  expect(agentsVideoOn(Settings.parse({ thinkingVideo: 'off', agentsVideo: true }))).toBe(true);
  expect(agentsVideoOn(Settings.parse({ thinkingVideo: 'background', agentsVideo: false }))).toBe(false);
});

test('the rail layout is a list of columns, and an old flat list becomes the right column with the Map in a new left column', () => {
  expect(defaultRailLayout).toEqual([['flame-chart.flame', 'pulse-line.chart', 'lot-map.map', 'system-monitor.memory-panel', 'system-monitor.network-panel'], defaultRail]);
  expect(Settings.parse({ railLayout: [['session-rail.mcp'], ['lot-map.map', 'session-rail.context']] }).railLayout).toEqual([['session-rail.mcp'], ['lot-map.map', 'session-rail.context']]);
  expect(Settings.parse({ railLayout: ['session-rail.outputs', 'session-rail.context'] }).railLayout).toEqual([['lot-map.map'], ['session-rail.outputs', 'session-rail.context']]);
  expect(Settings.safeParse({ railLayout: [[], [], [], [], [], [], []] }).success).toBe(false);
  expect(Settings.safeParse({ railLayout: [['a'], 'b'] }).success).toBe(false);
});

test('accepts only a named pipe as the pipe name', () => {
  expect(Settings.safeParse({ pipeName: '47801' }).success).toBe(false);
  expect(Settings.safeParse({ pipeName: '\\\\.\\pipe\\harness-test-1' }).success).toBe(true);
  expect(Settings.safeParse({ pipeName: '\\\\?\\pipe\\harness-test-1' }).success).toBe(true);
});

test('zoom in and zoom out move one Chromium zoom step', () => {
  expect(stepZoom(100, 'in')).toBe(110);
  expect(stepZoom(110, 'in')).toBe(125);
  expect(stepZoom(25, 'in')).toBe(33);
  expect(stepZoom(400, 'in')).toBe(500);
  expect(stepZoom(100, 'out')).toBe(90);
  expect(stepZoom(67, 'out')).toBe(50);
  expect(stepZoom(33, 'out')).toBe(25);
});

test('the zoom stops at 25% and at 500%', () => {
  expect(stepZoom(25, 'out')).toBe(25);
  expect(stepZoom(500, 'in')).toBe(500);
});

test('reset goes back to the default zoom of 110% from any step', () => {
  expect(stepZoom(25, 'reset')).toBe(110);
  expect(stepZoom(500, 'reset')).toBe(110);
  expect(stepZoom(100, 'reset')).toBe(110);
});

test('the zoom factor of 33% and 67% is one third and two thirds, as in Chromium', () => {
  expect(zoomFactor(100)).toBe(1);
  expect(zoomFactor(125)).toBe(1.25);
  expect(zoomFactor(33)).toBe(1 / 3);
  expect(zoomFactor(67)).toBe(2 / 3);
});

test('settings.json takes only a Chromium zoom step as the zoom', () => {
  expect(Settings.safeParse({ zoom: 175 }).success).toBe(true);
  expect(Settings.safeParse({ zoom: 120 }).success).toBe(false);
  expect(Settings.safeParse({ zoom: 600 }).success).toBe(false);
});

test('a panel zoom moves one Chromium zoom step, and settings.json keeps only the panels that are not at 100%', () => {
  expect(stepPanelZoom({}, 'sidebar', 'in')).toEqual({ sidebar: 110 });
  expect(stepPanelZoom({ sidebar: 110, rail: 90 }, 'sidebar', 'out')).toEqual({ rail: 90 });
  expect(stepPanelZoom({ main: 500 }, 'main', 'in')).toEqual({ main: 500 });
  expect(Settings.parse({ panelZoom: { statusLine: 150 } }).panelZoom).toEqual({ statusLine: 150 });
  expect(Settings.safeParse({ panelZoom: { sidebar: 120 } }).success).toBe(false);
});

const samples = path.join(import.meta.dirname, 'settings-samples');

test.each(fs.readdirSync(samples))('the stored settings of the release %s stay valid: a schema change that refuses an older value needs a reader for the old form', (name) => {
  const sample = JSON.parse(fs.readFileSync(path.join(samples, name), 'utf8')) as Record<string, unknown>;
  expect(settingsFrom(sample).refused).toEqual([]);
});

test('a value that the schema refuses costs only its own key', () => {
  const { settings, refused } = settingsFrom({ zoom: 125, tabDesign: 'gone', sessionsPerProject: 12, keyOfANewerBuild: true });
  expect(settings).toEqual({ ...Settings.parse({}), zoom: 125, sessionsPerProject: 12 });
  expect(refused).toEqual([{ key: 'tabDesign', value: 'gone', problem: expect.stringMatching(/^tabDesign: /) }]);
});
