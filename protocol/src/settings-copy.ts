import { z } from 'zod';
import { DeviceId } from './devices.ts';
import { defaultSettings, Settings } from './settings.ts';

export const settingGroups = ['look', 'zoom', 'sidebar', 'chat', 'rail', 'prompts', 'new-session', 'helpers', 'alerts', 'stats', 'devices', 'extensions'] as const;

export const SettingGroup = z.enum(settingGroups);

export type SettingGroup = z.infer<typeof SettingGroup>;

export const groupNames: Record<SettingGroup, string> = {
  look: 'Look and animations',
  zoom: 'Zoom',
  sidebar: 'Sidebar and lists',
  chat: 'Chat view',
  rail: 'Status line and rail',
  prompts: 'Prompt templates, Activity phrases, and Whip messages',
  'new-session': 'New Session defaults',
  helpers: 'Keep going, Keep warm, and helper models',
  alerts: 'Alerts and sounds',
  stats: 'Stats',
  devices: 'Device names and icons',
  extensions: 'Extension switches',
};

export type SettingClass = SettingGroup | 'never';

export const settingClasses: Record<keyof Settings, SettingClass> = {
  port: 'never',
  pipeName: 'never',
  claudeFolder: 'never',
  extensions: 'extensions',
  zoom: 'zoom',
  panelZoom: 'zoom',
  mergeTopBar: 'look',
  tabDesign: 'look',
  colorScheme: 'look',
  grouping: 'sidebar',
  sessionSort: 'sidebar',
  projectSort: 'sidebar',
  flairs: 'sidebar',
  sessionsPerProject: 'sidebar',
  showArchived: 'sidebar',
  filterMode: 'sidebar',
  filterActive: 'sidebar',
  filterUnread: 'sidebar',
  filterTabs: 'sidebar',
  sessionDevices: 'sidebar',
  newSessionDevicesOff: 'never',
  listSorts: 'sidebar',
  defaultTranscriptView: 'chat',
  proseWidth: 'chat',
  imagePreviewHeight: 'chat',
  pictureZoomSpeed: 'chat',
  pathPreviews: 'chat',
  chatWrap: 'chat',
  fileLinkPrompt: 'chat',
  harnessCommands: 'never',
  snippetWrap: 'chat',
  snippetLineNumbers: 'chat',
  spellCheck: 'chat',
  screenFacts: 'never',
  activityPhrases: 'prompts',
  spinnerAnimation: 'look',
  runningDotAnimation: 'look',
  taskbarAnimation: 'look',
  glyphWater: 'look',
  glyphWaterLook: 'look',
  thinkingVideo: 'look',
  agentsVideo: 'look',
  thinkingVideoFit: 'look',
  thinkingVideoBacking: 'look',
  thinkingVideoBackingShape: 'look',
  statusLine: 'rail',
  statusLineRows: 'rail',
  statusLineLow: 'rail',
  moduleOptions: 'rail',
  moduleSizes: 'rail',
  railLayout: 'rail',
  railTree: 'rail',
  scrollBars: 'look',
  defaultModel: 'new-session',
  defaultEffort: 'new-session',
  defaultPermissionMode: 'never',
  autoCompactWindow: 'new-session',
  subagentLimit: 'new-session',
  defaultShell: 'never',
  riderPath: 'never',
  keepGoingMinutes: 'helpers',
  keepGoingPrompt: 'never',
  keepWarmHours: 'helpers',
  keepWarmMinutes: 'helpers',
  promptTemplates: 'prompts',
  sessionNames: 'helpers',
  sessionNameModel: 'helpers',
  agentSearch: 'helpers',
  updateCheck: 'never',
  updateCheckAtStart: 'never',
  extensionSettings: 'never',
  devices: 'never',
  deviceLooks: 'devices',
  devicePort: 'never',
};

const settingNames: Partial<Record<keyof Settings, string>> = {
  extensions: 'Extension switches',
  zoom: 'Zoom',
  panelZoom: 'Panel zooms',
  mergeTopBar: 'Merge the top bar into the Tab row',
  tabDesign: 'Tab design',
  colorScheme: 'Custom color scheme',
  grouping: 'Grouping',
  sessionSort: 'Session sort',
  projectSort: 'Project sort',
  flairs: 'Flairs',
  sessionsPerProject: 'Sessions per Project',
  showArchived: 'Show archived',
  filterMode: 'Filter mode',
  filterActive: 'Only active Sessions',
  filterUnread: 'Only unread Sessions',
  filterTabs: 'Only Tabs that work or are unread',
  sessionDevices: 'Sessions of',
  listSorts: 'List sorts',
  defaultTranscriptView: 'Default Transcript view',
  proseWidth: 'Prose width',
  imagePreviewHeight: 'Image preview height',
  pictureZoomSpeed: 'Picture zoom speed',
  pathPreviews: 'Previews of picture paths',
  chatWrap: 'Wrap text in a narrow chat',
  fileLinkPrompt: 'Tell Claude how to name a file',
  snippetWrap: 'Wrap long lines in snippets',
  snippetLineNumbers: 'Line numbers in snippets',
  spellCheck: 'Spell check',
  activityPhrases: 'Activity phrases',
  spinnerAnimation: 'Spinner animation',
  runningDotAnimation: 'Running dot animation',
  taskbarAnimation: 'Taskbar animation',
  glyphWater: 'Background animation',
  glyphWaterLook: 'Background animation look',
  thinkingVideo: 'Thinking video',
  agentsVideo: 'Agents running video',
  thinkingVideoFit: 'Thinking video fit',
  thinkingVideoBacking: 'Thinking video backing',
  thinkingVideoBackingShape: 'Thinking video backing shape',
  statusLine: 'Status line layout',
  statusLineRows: 'Rows of the status line',
  statusLineLow: 'One low status line in a low window',
  moduleOptions: 'Module options',
  moduleSizes: 'Module sizes',
  railLayout: 'Rail layout',
  railTree: 'Rail parts',
  scrollBars: 'Scroll bars',
  defaultModel: 'Default model',
  defaultEffort: 'Default effort',
  autoCompactWindow: 'Auto-compact window',
  subagentLimit: 'Subagent limit',
  keepGoingMinutes: 'Idle time before a keep-going Prompt',
  keepWarmHours: 'How long Keep warm lasts',
  keepWarmMinutes: 'Time between two Keep warm pings',
  promptTemplates: 'Prompt templates',
  sessionNames: 'Name a Session that has no name',
  sessionNameModel: 'Model for Session names',
  agentSearch: 'Agent search model and effort',
  deviceLooks: 'Names, icons, and colors',
};

const builtInPick = /^[a-z0-9][a-z0-9-]{0,60}$/;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const builtInPicks = (value: unknown): Record<string, unknown> | undefined => {
  if (!isRecord(value)) return undefined;
  const kept = Object.fromEntries(Object.entries(value).filter(([, pick]) => typeof pick === 'string' && builtInPick.test(pick)));
  return Object.keys(kept).length === 0 ? undefined : kept;
};

const filePicks = (value: unknown): Record<string, unknown> => (isRecord(value) ? Object.fromEntries(Object.entries(value).filter(([, pick]) => !(typeof pick === 'string' && builtInPick.test(pick)))) : {});

export type ExtensionPart = { group: SettingGroup; name: string; clean?(value: unknown): unknown; merge?(here: unknown, there: unknown): unknown };

export const extensionParts: Record<string, Record<string, ExtensionPart>> = {
  inbox: {
    volume: { group: 'alerts', name: 'Volume' },
    sounds: { group: 'alerts', name: 'Sound of each Alert kind on or off' },
    notifications: { group: 'alerts', name: 'Windows notification of each Alert kind' },
    soundPicks: {
      group: 'alerts',
      name: 'Built-in sound of each Alert kind',
      clean: builtInPicks,
      merge: (here, there) => {
        const merged = { ...filePicks(here), ...(isRecord(there) ? there : {}) };
        return Object.keys(merged).length === 0 ? undefined : merged;
      },
    },
    agentSessions: { group: 'helpers', name: 'Notifications of Sessions that an agent started' },
  },
  stats: {
    monthlyPlanFee: { group: 'stats', name: 'Monthly plan fee' },
    modelColors: { group: 'stats', name: 'Model colors' },
  },
  agents: {
    flowPart: { group: 'rail', name: 'Flow part of the Agents Module' },
  },
  'pulse-line': {
    lines: { group: 'rail', name: 'Pulse lines' },
    overlap: { group: 'rail', name: 'Pulse overlap' },
    legend: { group: 'rail', name: 'Pulse legend' },
    sessionColor: { group: 'rail', name: 'Pulse color of the Session' },
    allColor: { group: 'rail', name: 'Pulse color of all Sessions' },
    sessionScale: { group: 'rail', name: 'Pulse scale of the Session' },
    allScale: { group: 'rail', name: 'Pulse scale of all Sessions' },
  },
  'status-line': {
    usageOff: { group: 'rail', name: 'Usage limits that the status line hides' },
  },
  'system-monitor': {
    folded: { group: 'rail', name: 'Folded system monitor Modules' },
    cpuColor: { group: 'rail', name: 'CPU color' },
    memoryColor: { group: 'rail', name: 'Memory color' },
    gpuColor: { group: 'rail', name: 'GPU color' },
    networkColor: { group: 'rail', name: 'Network color' },
    diskColor: { group: 'rail', name: 'Disk color' },
  },
  whip: {
    messages: { group: 'prompts', name: 'Whip messages' },
  },
};

export type CopyItem = { id: string; group: SettingGroup; name: string } & ({ key: keyof Settings; extension?: undefined } | { key?: undefined; extension: string; setting: string; part: ExtensionPart });

export const extensionItemId = (extension: string, setting: string): string => `extensionSettings.${extension}.${setting}`;

export const copyItems: readonly CopyItem[] = [
  ...(Object.keys(settingClasses) as Array<keyof Settings>).flatMap((key): CopyItem[] => {
    const group = settingClasses[key];
    return group === 'never' ? [] : [{ id: key, key, group, name: settingNames[key] ?? key }];
  }),
  ...Object.entries(extensionParts).flatMap(([extension, parts]) => Object.entries(parts).map(([setting, part]): CopyItem => ({ id: extensionItemId(extension, setting), extension, setting, part, group: part.group, name: part.name }))),
];

const itemsById: ReadonlyMap<string, CopyItem> = new Map(copyItems.map((item) => [item.id, item]));

export const copyItem = (id: string): CopyItem | undefined => itemsById.get(id);

export type CopyValues = Record<string, unknown>;

export function homeValues(settings: Settings, picked: readonly string[], clean = true): CopyValues {
  const values: CopyValues = {};
  for (const item of copyItems) {
    if (item.extension === undefined) {
      if (picked.includes(item.key)) values[item.id] = settings[item.key];
      continue;
    }
    const raw = settings.extensionSettings[item.extension]?.[item.setting];
    const value = clean && item.part.clean !== undefined ? item.part.clean(raw) : raw;
    if (value !== undefined) values[item.id] = value;
  }
  return values;
}

export type SchemaOf = (extension: string, setting: string) => z.ZodType | undefined;

export type Checked = { values: CopyValues; dropped: string[]; skip: ReadonlySet<string> };

export function checkedValues(raw: unknown, extensionSchema: SchemaOf, clean = true): Checked {
  const values: CopyValues = {};
  const dropped: string[] = [];
  for (const [id, value] of Object.entries(isRecord(raw) ? raw : {})) {
    const item = copyItem(id);
    const schema = item === undefined ? undefined : item.extension === undefined ? (Settings.shape[item.key] as z.ZodType) : extensionSchema(item.extension, item.setting);
    const parsed = value === undefined ? undefined : schema?.safeParse(value);
    const kept = item === undefined || parsed === undefined || !parsed.success ? undefined : clean && item.extension !== undefined && item.part.clean !== undefined ? item.part.clean(parsed.data) : parsed.data;
    if (kept === undefined) dropped.push(id);
    else values[id] = kept;
  }
  const unknown = copyItems.filter((item) => item.extension !== undefined && extensionSchema(item.extension, item.setting) === undefined).map((item) => item.id);
  return { values, dropped, skip: new Set([...dropped, ...unknown]) };
}

const same = (first: unknown, second: unknown): boolean => JSON.stringify(first) === JSON.stringify(second);

export function hereValue(settings: Settings, item: CopyItem): unknown {
  return item.extension === undefined ? settings[item.key] : settings.extensionSettings[item.extension]?.[item.setting];
}

export function nextValue(settings: Settings, item: CopyItem, values: CopyValues): unknown {
  if (item.extension === undefined) return Object.hasOwn(values, item.id) ? values[item.id] : defaultSettings[item.key];
  const there = Object.hasOwn(values, item.id) ? values[item.id] : undefined;
  return item.part.merge === undefined ? there : item.part.merge(hereValue(settings, item), there);
}

export type Difference = { item: CopyItem; here: unknown; next: unknown };

const noSkip: ReadonlySet<string> = new Set();

export function differences(settings: Settings, values: CopyValues, skip: ReadonlySet<string> = noSkip): Difference[] {
  return copyItems.flatMap((item) => {
    if (skip.has(item.id)) return [];
    const here = hereValue(settings, item);
    const next = nextValue(settings, item, values);
    return same(here, next) ? [] : [{ item, here, next }];
  });
}

export function copyChange(settings: Settings, values: CopyValues, groups: readonly SettingGroup[], skip: ReadonlySet<string> = noSkip): { change: Partial<Settings>; count: number } {
  const picked = differences(settings, values, skip).filter((difference) => groups.includes(difference.item.group));
  const change: Record<string, unknown> = {};
  let extensionSettings: Record<string, Record<string, unknown>> | null = null;
  for (const { item, next } of picked) {
    if (item.extension === undefined) {
      change[item.key] = Object.hasOwn(values, item.id) ? values[item.id] : undefined;
      continue;
    }
    extensionSettings ??= Object.fromEntries(Object.entries(settings.extensionSettings).map(([name, part]) => [name, { ...part }]));
    const part = (extensionSettings[item.extension] ??= {});
    if (next === undefined) delete part[item.setting];
    else part[item.setting] = next;
    if (Object.keys(part).length === 0) delete extensionSettings[item.extension];
  }
  if (extensionSettings !== null) change.extensionSettings = Object.keys(extensionSettings).length === 0 ? undefined : extensionSettings;
  return { change: change as Partial<Settings>, count: picked.length };
}

const shortLimit = 70;

const cut = (text: string): string => (text.length > shortLimit ? `${text.slice(0, shortLimit - 1)}…` : text);

export function shortValue(value: unknown): string {
  if (value === undefined || value === null) return 'Default';
  if (typeof value === 'boolean') return value ? 'On' : 'Off';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return cut(value);
  if (Array.isArray(value)) {
    const texts = value.every((entry) => typeof entry === 'string' || typeof entry === 'number');
    const joined = value.join(', ');
    return texts && joined.length <= shortLimit ? joined || 'None' : `${value.length} ${value.length === 1 ? 'item' : 'items'}`;
  }
  return cut(JSON.stringify(value));
}

export type SettingChange = { id: string; name: string; here: string; there: string; lines?: string[] };

const nameLimit = 6;

const names = (list: readonly string[]): string => {
  const shown = list.slice(0, nameLimit).map((name) => (name.length > 40 ? `${name.slice(0, 39)}…` : name));
  return list.length > nameLimit ? `${shown.join(', ')}, and ${list.length - nameLimit} more` : shown.join(', ');
};

const templatesOf = (value: unknown): Map<string, string> => {
  const found = new Map<string, string>();
  for (const entry of Array.isArray(value) ? value : []) if (isRecord(entry) && typeof entry.name === 'string' && typeof entry.text === 'string' && !found.has(entry.name)) found.set(entry.name, entry.text);
  return found;
};

const templateCount = (value: unknown): string => {
  const count = templatesOf(value).size;
  return `${count} ${count === 1 ? 'template' : 'templates'}`;
};

export function templateLines(here: unknown, next: unknown): string[] {
  const before = templatesOf(here);
  const after = templatesOf(next);
  const added = [...after.keys()].filter((name) => !before.has(name));
  const changed = [...after.keys()].filter((name) => before.has(name) && before.get(name) !== after.get(name));
  const gone = [...before.keys()].filter((name) => !after.has(name));
  const lines = [added.length > 0 ? `New: ${names(added)}` : null, changed.length > 0 ? `New text: ${names(changed)}` : null, gone.length > 0 ? `Gone: ${names(gone)}` : null].filter((line) => line !== null);
  return lines.length > 0 ? lines : ['The same templates in another order'];
}

const deviceCount = (value: unknown): string => {
  const count = isRecord(value) ? Object.keys(value).length : 0;
  return `${count} ${count === 1 ? 'Device' : 'Devices'}`;
};

function lookLines(here: unknown, next: unknown): string[] {
  const before = isRecord(here) ? here : {};
  const after = isRecord(next) ? next : {};
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((id) => !same(before[id], after[id])).map((id) => after[id] ?? before[id]);
  return [`Changed: ${names(changed.flatMap((look) => (isRecord(look) ? [String(look.name)] : [])))}`];
}

const changeOf = ({ item, here, next }: Difference): SettingChange => {
  const { id, name } = item;
  if (item.key === 'promptTemplates') return { id, name, here: templateCount(here), there: templateCount(next), lines: templateLines(here, next) };
  if (item.key === 'deviceLooks') return { id, name, here: deviceCount(here), there: deviceCount(next), lines: lookLines(here, next) };
  return { id, name, here: shortValue(here), there: shortValue(next) };
};

export type GroupPreview = { group: SettingGroup; name: string; changes: SettingChange[] };

export type SettingsPreview = { device: string; version: string; groups: GroupPreview[]; dropped: number };

export function previewOf(settings: Settings, values: CopyValues, skip: ReadonlySet<string> = noSkip): GroupPreview[] {
  const found = differences(settings, values, skip);
  return settingGroups.map((group) => ({
    group,
    name: groupNames[group],
    changes: found.filter((difference) => difference.item.group === group).map(changeOf),
  }));
}

export const settingsAnswerLimit = 2_000_000;

export const SettingsAnswer = z.object({ v: z.literal(1), version: z.string().max(100), values: z.record(z.string().max(200), z.unknown()) });

const requestId = z.number().int();

export const settingsCopyClientMessages = [
  z.object({ type: z.literal('device-settings-read'), id: requestId, deviceId: DeviceId }),
  z.object({ type: z.literal('device-settings-apply'), id: requestId, deviceId: DeviceId, groups: z.array(SettingGroup).max(settingGroups.length) }),
  z.object({ type: z.literal('device-settings-undo'), id: requestId }),
] as const;

export type SettingsCopyClientMessage = z.infer<(typeof settingsCopyClientMessages)[number]>;

const settingsCopyTypes: ReadonlySet<string> = new Set(settingsCopyClientMessages.map((schema) => schema.shape.type.value));

export const isSettingsCopyMessage = (message: { type: string }): message is SettingsCopyClientMessage => settingsCopyTypes.has(message.type);

export type SettingsCopyServerMessage =
  | { type: 'device-settings'; id: number; preview: SettingsPreview | null; undo: number | null; error: string | null }
  | { type: 'device-settings-done'; id: number; changed: number; undo: number | null; restart: boolean; error: string | null };
