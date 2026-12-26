import { z } from 'zod';
import type { ClientMessage, RailState } from './index.ts';
import { defaultSettings, isDefault, Settings, stepZoom, type PageKey, type PageSettings } from './settings.ts';
import { extensionItemId, extensionParts, settingClasses } from './settings-copy.ts';
import type { TerminalsState } from './terminals.ts';

export const ownGroups = ['panels', 'look', 'zoom', 'sidebar', 'chat', 'git'] as const;

export type OwnGroup = (typeof ownGroups)[number];

export const ownTexts: Record<OwnGroup, { name: string; line: string }> = {
  panels: { name: 'Panels and status line', line: 'Sizes and contents of the left, right, and bottom panels, and the status line.' },
  look: { name: 'Look and animations', line: 'Tab design, colors, scroll bars, videos, and animations.' },
  zoom: { name: 'Zoom', line: 'The zoom of each panel.' },
  sidebar: { name: 'Sidebar and lists', line: 'Grouping, sorts, and filters.' },
  chat: { name: 'Chat view', line: 'Transcript view, text width, wrapping, picture previews, picture zoom speed, and spell check.' },
  git: { name: 'Git page view', line: 'Panel sizes, diff view, and lists of the Git page.' },
};

export const ownGroupsOf = (ownView: Readonly<Record<string, boolean>>): OwnGroup[] => ownGroups.filter((group) => ownView[group] !== false);

export const ownSwitches = (groups: readonly OwnGroup[]): Record<string, boolean> => Object.fromEntries(ownGroups.filter((group) => !groups.includes(group)).map((group) => [group, false]));

const chatView: ReadonlySet<string> = new Set(['proseWidth', 'imagePreviewHeight', 'pictureZoomSpeed', 'pathPreviews', 'chatWrap', 'snippetWrap', 'snippetLineNumbers', 'spellCheck'] satisfies Array<keyof Settings>);

export function ownGroupOf(key: keyof Settings): OwnGroup | null {
  if (key === 'screenFacts') return 'look';
  if (key === 'newSessionDevicesOff') return 'sidebar';
  const group = settingClasses[key];
  if (group === 'chat') return chatView.has(key) ? 'chat' : null;
  if (group === 'rail') return 'panels';
  return group === 'look' || group === 'zoom' || group === 'sidebar' ? group : null;
}

const gitView = [
  'layout',
  'compactBranchLabels',
  'fileListMode',
  'localChangesListMode',
  'branchSort',
  'remoteBranchSort',
  'tagSort',
  'showWorktrees',
  'diffLayout',
  'diffContext',
  'diffEntireFile',
  'diffIgnoreWhitespace',
  'diffShowWhitespace',
  'diffWordWrap',
  'diffChangeMarks',
  'diffFontSize',
  'diffTabWidth',
  'syntaxColors',
  'imageDiffHighlightPixels',
  'activityDetail',
  'mergerLayout',
];

const extensionView: ReadonlyArray<{ extension: string; setting: string; group: OwnGroup }> = [
  ...Object.entries(extensionParts).flatMap(([extension, parts]) => Object.entries(parts).flatMap(([setting, part]) => (part.group === 'rail' ? [{ extension, setting, group: 'panels' as const }] : []))),
  { extension: 'system-monitor', setting: 'bottom', group: 'panels' },
  { extension: 'system-monitor', setting: 'rail', group: 'panels' },
  { extension: 'pulse-line', setting: 'pcs', group: 'panels' },
  { extension: 'pulse-line', setting: 'allPcs', group: 'panels' },
  { extension: 'status-line', setting: 'memoryPcs', group: 'panels' },
  { extension: 'stats', setting: 'modelColors', group: 'look' },
  { extension: 'stats', setting: 'pcs', group: 'sidebar' },
  ...gitView.map((setting) => ({ extension: 'git', setting, group: 'git' as const })),
];

export const GitLayout = z.object({ sidebar: z.number().nullable(), details: z.number().nullable(), side: z.number().nullable(), columns: z.record(z.string(), z.number()), panes: z.record(z.string(), z.number()).default({}) });

export type GitLayout = z.infer<typeof GitLayout>;

export const gitLayoutId = 'data.git.layout';

const size = z.number().int().positive().nullable();

const railFields = {
  hidden: z.boolean(),
  pageHidden: z.boolean(),
  statusHidden: z.boolean(),
  collapsed: z.array(z.string()),
  width: size,
  sidebarWidth: size,
  parts: z.array(z.string()),
  partsInLayout: z.boolean(),
  columns: z.array(z.number().positive().nullable()),
  overlayWidth: size,
  heights: z.record(z.string(), z.number().int().positive()),
} satisfies Partial<Record<keyof RailState, z.ZodType>>;

type RailField = keyof typeof railFields;

type Place = { kind: 'setting'; key: PageKey } | { kind: 'extension'; extension: string; setting: string } | { kind: 'rail'; field: RailField } | { kind: 'terminal'; field: 'height' | 'fill' } | { kind: 'layout' };

export type OwnItem = { id: string; group: OwnGroup; schema: z.ZodType; place: Place };

export const railId = (field: RailField): string => `rail.${field}`;

export const ownItems: readonly OwnItem[] = [
  ...(Object.keys(settingClasses) as PageKey[]).flatMap((key): OwnItem[] => {
    const group = ownGroupOf(key);
    return group === null ? [] : [{ id: key, group, schema: Settings.shape[key], place: { kind: 'setting', key } }];
  }),
  ...extensionView.map(({ extension, setting, group }): OwnItem => ({ id: extensionItemId(extension, setting), group, schema: z.unknown(), place: { kind: 'extension', extension, setting } })),
  ...(Object.keys(railFields) as RailField[]).map((field): OwnItem => ({ id: railId(field), group: 'panels', schema: railFields[field], place: { kind: 'rail', field } })),
  { id: 'terminal.height', group: 'panels', schema: size, place: { kind: 'terminal', field: 'height' } },
  { id: 'terminal.fill', group: 'panels', schema: z.boolean(), place: { kind: 'terminal', field: 'fill' } },
  { id: gitLayoutId, group: 'git', schema: GitLayout, place: { kind: 'layout' } },
];

const itemsById: ReadonlyMap<string, OwnItem> = new Map(ownItems.map((item) => [item.id, item]));

export type OwnValues = Record<string, unknown>;

export type OwnView = { groups: OwnGroup[]; values: OwnValues };

type ExtensionSettings = PageSettings['extensionSettings'];

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export function checkedOwn(raw: unknown, groups: readonly OwnGroup[]): OwnValues {
  const values: OwnValues = {};
  for (const [id, value] of Object.entries(isRecord(raw) ? raw : {})) {
    const item = itemsById.get(id);
    if (item === undefined || !groups.includes(item.group) || value === undefined) continue;
    if (value === null && (item.place.kind === 'setting' || item.place.kind === 'extension')) {
      values[id] = null;
      continue;
    }
    const parsed = item.schema.safeParse(value);
    if (parsed.success) values[id] = parsed.data;
  }
  return values;
}

export type ViewSource = { settings: PageSettings; rail: RailState; terminals: Pick<TerminalsState, 'height' | 'fill'>; layout: GitLayout | null };

function valueIn(source: ViewSource, place: Place): unknown {
  if (place.kind === 'setting') return source.settings[place.key];
  if (place.kind === 'extension') return source.settings.extensionSettings[place.extension]?.[place.setting];
  if (place.kind === 'rail') return source.rail[place.field];
  return place.kind === 'terminal' ? source.terminals[place.field] : source.layout;
}

export function ownValuesOf(source: ViewSource, groups: readonly OwnGroup[]): OwnValues {
  return Object.fromEntries(ownItems.filter((item) => groups.includes(item.group) && (item.place.kind !== 'layout' || source.layout !== null)).map((item) => [item.id, valueIn(source, item.place) ?? null]));
}

function withSetting(all: ExtensionSettings, extension: string, setting: string, value: unknown): ExtensionSettings {
  const { [setting]: _old, ...part } = all[extension] ?? {};
  if (value !== undefined && value !== null) part[setting] = value;
  const { [extension]: _part, ...rest } = all;
  return Object.keys(part).length === 0 ? rest : { ...rest, [extension]: part };
}

const withOwn = (all: ExtensionSettings, values: OwnValues): ExtensionSettings =>
  Object.entries(values).reduce((next, [id, value]) => {
    const place = itemsById.get(id)?.place;
    return place?.kind === 'extension' ? withSetting(next, place.extension, place.setting, value) : next;
  }, all);

export function overlaySettings(settings: PageSettings, values: OwnValues): PageSettings {
  const next: Record<string, unknown> = { ...settings, extensionSettings: withOwn(settings.extensionSettings, values) };
  for (const [id, value] of Object.entries(values)) {
    const place = itemsById.get(id)?.place;
    if (place?.kind === 'setting') next[place.key] = value ?? defaultSettings[place.key];
  }
  return next as PageSettings;
}

export function overlayPicked(picked: readonly string[], values: OwnValues): string[] {
  const own = Object.entries(values).flatMap(([id, value]) => (value !== null && itemsById.get(id)?.place.kind === 'setting' && !isDefault(id as PageKey, value) ? [id] : []));
  return [...picked.filter((key) => !Object.hasOwn(values, key)), ...own];
}

const fieldsOf = (values: OwnValues, kind: 'rail' | 'terminal'): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(values).flatMap(([id, value]) => {
      const place = itemsById.get(id)?.place;
      return place !== undefined && 'field' in place && place.kind === kind ? [[place.field, value]] : [];
    }),
  );

export const overlayRail = (rail: RailState, values: OwnValues): RailState => ({ ...rail, ...fieldsOf(values, 'rail') });

export const overlayTerminals = (terminals: TerminalsState, values: OwnValues): TerminalsState => ({ ...terminals, ...fieldsOf(values, 'terminal') });

const same = (first: unknown, second: unknown): boolean => JSON.stringify(first ?? null) === JSON.stringify(second ?? null);

function changedSettings(before: ExtensionSettings, after: ExtensionSettings): Array<{ extension: string; setting: string; value: unknown }> {
  const keys = (first: object | undefined, second: object | undefined): string[] => [...new Set([...Object.keys(first ?? {}), ...Object.keys(second ?? {})])];
  return keys(before, after).flatMap((extension) => keys(before[extension], after[extension]).flatMap((setting) => (same(before[extension]?.[setting], after[extension]?.[setting]) ? [] : [{ extension, setting, value: after[extension]?.[setting] }])));
}

export type OwnChange = { values: OwnValues; rest: ClientMessage | null };

export function ownChange(message: ClientMessage, owns: (id: string) => boolean, shown: PageSettings, host: PageSettings): OwnChange | null {
  if (message.type === 'settings-change' && message.key === 'extensionSettings') {
    const given = Settings.shape.extensionSettings.parse(message.value);
    const own = changedSettings(shown.extensionSettings, given).filter((change) => owns(extensionItemId(change.extension, change.setting)));
    const back = Object.fromEntries(ownItems.flatMap((item) => (item.place.kind === 'extension' && owns(item.id) ? [[item.id, host.extensionSettings[item.place.extension]?.[item.place.setting] ?? null]] : [])));
    const rest = withOwn(given, back);
    return {
      values: Object.fromEntries(own.map((change) => [extensionItemId(change.extension, change.setting), change.value ?? null])),
      rest: changedSettings(host.extensionSettings, rest).length === 0 ? null : { ...message, value: rest },
    };
  }
  if (message.type === 'settings-change') return owns(message.key) ? { values: { [message.key]: message.value ?? null }, rest: null } : null;
  if (message.type === 'zoom') return owns('zoom') ? { values: { zoom: message.step === 'reset' ? null : stepZoom(shown.zoom, message.step) }, rest: null } : null;
  if (message.type === 'rail-convert') return owns(railId('columns')) ? { values: {}, rest: null } : null;
  if (message.type !== 'rail' && message.type !== 'terminal-layout') return null;
  const kind = message.type === 'rail' ? 'rail' : 'terminal';
  const fields = Object.entries(message).filter(([field, value]) => field !== 'type' && value !== undefined);
  const own = fields.filter(([field]) => owns(`${kind}.${field}`));
  if (own.length === 0) return null;
  const rest = fields.filter(([field]) => !owns(`${kind}.${field}`));
  return { values: Object.fromEntries(own.map(([field, value]) => [`${kind}.${field}`, value])), rest: rest.length === 0 ? null : ({ type: message.type, ...Object.fromEntries(rest) } as ClientMessage) };
}

export function changeMessages(values: OwnValues, extensionSettings: ExtensionSettings): ClientMessage[] {
  const settings = Object.entries(values).flatMap(([id, value]): ClientMessage[] => {
    const place = itemsById.get(id)?.place;
    return place?.kind === 'setting' ? [{ type: 'settings-change', key: place.key, ...(value === null ? {} : { value }) }] : [];
  });
  const extensions = withOwn(extensionSettings, values);
  const { partsInLayout: _parts, ...rail } = fieldsOf(values, 'rail');
  const terminal = fieldsOf(values, 'terminal');
  return [
    ...settings,
    ...(changedSettings(extensionSettings, extensions).length === 0 ? [] : [{ type: 'settings-change' as const, key: 'extensionSettings' as const, value: extensions }]),
    ...(Object.keys(rail).length === 0 ? [] : [{ type: 'rail' as const, ...rail }]),
    ...(Object.keys(terminal).length === 0 ? [] : [{ type: 'terminal-layout' as const, ...terminal }]),
  ];
}

const LayoutPatch = GitLayout.omit({ panes: true }).partial();

const PanePatch = z.object({ key: z.string(), size: z.number().nullable() });

export function gitLayoutAfter(layout: GitLayout, action: string, input: unknown): GitLayout | null {
  if (action === 'setLayout') {
    const patch = LayoutPatch.safeParse(input);
    return patch.success ? { ...layout, ...(patch.data as Partial<GitLayout>) } : null;
  }
  const pane = action === 'setPane' ? PanePatch.safeParse(input) : null;
  if (pane?.success !== true) return null;
  const { [pane.data.key]: _old, ...panes } = layout.panes;
  return { ...layout, panes: pane.data.size === null ? panes : { ...panes, [pane.data.key]: pane.data.size } };
}

export function gitLayoutCalls(before: GitLayout, after: GitLayout): Array<{ action: 'setLayout' | 'setPane'; input: unknown }> {
  const { panes: panesBefore, ...sizesBefore } = before;
  const { panes: panesAfter, ...sizesAfter } = after;
  const panes = [...new Set([...Object.keys(panesBefore), ...Object.keys(panesAfter)])].filter((key) => panesBefore[key] !== panesAfter[key]);
  return [...(same(sizesBefore, sizesAfter) ? [] : [{ action: 'setLayout' as const, input: sizesAfter }]), ...panes.map((key) => ({ action: 'setPane' as const, input: { key, size: panesAfter[key] ?? null } }))];
}
