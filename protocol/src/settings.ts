import { z } from 'zod';
import { claudeCodeChoice, effortLevels, lastUsedChoice, permissionModes } from './launch.ts';
import { ListSort } from './list-sort.ts';
import { defaultActivityPhrases } from './activity-phrases.ts';
import { videoFits, waterLooks } from './water-looks.ts';
import { RailTree } from './rail-tree.ts';
import { scrollBars } from './scroll-bars.ts';
import { CompactWindow, defaultCompactWindow } from './compact.ts';
import { microManage } from './directives.ts';
import { DeviceId, DeviceLook, devicePortDefault, DevicesSettings } from './devices.ts';

export { videoFits, waterLooks, type VideoFit, type WaterLook } from './water-looks.ts';

export const zoomSteps = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500] as const;

export type Zoom = (typeof zoomSteps)[number];

export const previewHeights = [100, 150, 200, 300, 400, 500, 600, 800, 1000] as const;

export type PreviewHeight = (typeof previewHeights)[number];

export const pictureZoomSpeeds = [10, 25, 40, 60] as const;

export type PictureZoomSpeed = (typeof pictureZoomSpeeds)[number];

export function stepPreviewHeight(height: PreviewHeight, step: 'bigger' | 'smaller'): PreviewHeight {
  const index = previewHeights.indexOf(height) + (step === 'bigger' ? 1 : -1);
  return previewHeights[Math.min(Math.max(index, 0), previewHeights.length - 1)] ?? 400;
}

export const defaultZoom: Zoom = 100;

export const defaultWindowZoom: Zoom = 110;

export const ZoomStep = z.enum(['in', 'out', 'reset']);

export type ZoomStep = z.infer<typeof ZoomStep>;

export function stepZoom(zoom: Zoom, step: ZoomStep): Zoom {
  if (step === 'reset') return defaultWindowZoom;
  const index = zoomSteps.indexOf(zoom) + (step === 'in' ? 1 : -1);
  return zoomSteps[Math.min(Math.max(index, 0), zoomSteps.length - 1)] ?? defaultZoom;
}

export function zoomFactor(zoom: Zoom): number {
  if (zoom === 33) return 1 / 3;
  if (zoom === 67) return 2 / 3;
  return zoom / 100;
}

export const panelNames = ['sidebar', 'main', 'pane', 'terminal', 'rail', 'statusLine'] as const;

export type PanelName = (typeof panelNames)[number];

export const PanelZooms = z.partialRecord(z.enum(panelNames), z.literal(zoomSteps));

export type PanelZooms = z.infer<typeof PanelZooms>;

export function stepPanelZoom(zooms: PanelZooms, panel: PanelName, step: Exclude<ZoomStep, 'reset'>): PanelZooms {
  const next = stepZoom(zooms[panel] ?? defaultZoom, step);
  const rest = Object.fromEntries(Object.entries(zooms).filter(([name]) => name !== panel));
  return next === defaultZoom ? rest : { ...rest, [panel]: next };
}

export const TranscriptView = z.enum(['normal', 'thinking', 'verbose']);

export type TranscriptView = z.infer<typeof TranscriptView>;

export const ProseWidth = z.enum(['text', 'full']);

export type ProseWidth = z.infer<typeof ProseWidth>;

export const Grouping = z.enum(['project', 'device', 'none']);

export const SessionSort = z.object({ by: z.enum(['activity', 'created', 'viewed', 'length', 'name', 'device']), direction: z.enum(['desc', 'asc']) });

export type SessionSort = z.infer<typeof SessionSort>;

export const ProjectSort = z.enum(['name', 'activity', 'drag']);

export const FilterMode = z.enum(['both', 'projects', 'sessions']);

export type FilterMode = z.infer<typeof FilterMode>;

export const flairNames = ['origin', 'activity', 'project', 'worktree', 'created', 'device', 'imported'] as const;

export type Flair = (typeof flairNames)[number];

export const Flairs = z.partialRecord(z.enum(flairNames), z.boolean());

export const Shell = z.enum(['powershell', 'git-bash', 'cmd']);

export type Shell = z.infer<typeof Shell>;

export const defaultRail = [
  'session-rail.context',
  'session-rail.mcp',
  'agents.flow',
  'session-rail.environment',
  'session-rail.outputs',
  'session-rail.tasks',
  'system-monitor.cpu-panel',
  'system-monitor.gpu-panel',
  'system-monitor.disk-panel',
];

export const mapPart = 'lot-map.map';

export const flamePart = 'flame-chart.flame';

export const defaultRailLayout = [[flamePart, 'pulse-line.chart', mapPart, 'system-monitor.memory-panel', 'system-monitor.network-panel'], defaultRail];

export const defaultRailParts = ['info', mapPart, flamePart];

export const railColumnLimit = 6;

export const RailLayout = z.union([z.array(z.array(z.string())).max(railColumnLimit), z.array(z.string()).transform((flat) => [[mapPart], flat])]);

export const statusRowBreak = '|';

export const statusRowLimit = 8;

export const defaultStatusLine = [
  'status-line.session',
  'status-line.git',
  'status-line.context',
  'status-line.tokens',
  'status-line.characters',
  'system-monitor.memory',
  'system-monitor.cpu',
  'pulse-line.pulse',
  statusRowBreak,
  'status-line.weekly',
  'status-line.fable',
  'status-line.session-clock',
  'status-line.cost',
  'status-line.words',
  'system-monitor.gpu',
  'system-monitor.disk',
  'pulse-line.pulse-all',
];

export const moduleSizes = ['1x1', '2x1', '1x2', '2x2'] as const;

export type ModuleSizeName = (typeof moduleSizes)[number];

export const liveLooks = ['breath', 'ripple', 'orbit', 'wave', 'bars', 'arc', 'morph', 'heartbeat', 'scan', 'radar', 'ember', 'frame'] as const;

export type LiveLook = (typeof liveLooks)[number];

export const dotLooks = ['breath', 'ripple', 'orbit', 'morph', 'heartbeat', 'ember', 'frame'] as const satisfies readonly LiveLook[];

export type DotLook = (typeof dotLooks)[number];

export const taskbarLooks = ['breath', 'ripple', 'morph', 'heartbeat', 'none'] as const satisfies ReadonlyArray<DotLook | 'none'>;

export type TaskbarLook = (typeof taskbarLooks)[number];

export const tabDesigns = ['classic', 'top-row', 'icon-row', 'one-line', 'marks-first', 'edge'] as const;

export type TabDesign = (typeof tabDesigns)[number];

export const ColorScheme = z.object({ on: z.boolean().default(false), hue: z.number().int().min(0).max(359).default(0), colors: z.record(z.string(), z.string().regex(/^#[0-9a-f]{6}$/)).default({}) });

export type ColorScheme = z.infer<typeof ColorScheme>;

export const thinkingVideos = ['off', 'background', 'block'] as const;

export type ThinkingVideo = (typeof thinkingVideos)[number];

export const backingShapes = ['box', 'halo'] as const;

export { defaultActivityPhrases };

export const defaultKeepGoingPrompt = 'Keep going. Continue the work that is left. If you wait for something, start the wait again. If all work is done, or if you need the user, say so in one line and turn Keep going off with: npm run keep-going -- off';

export const keepGoingMinuteChoices = [1, 2, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240] as const;

export const updateChecks = ['day', 'week', 'month', 'never'] as const;

export type UpdateCheckPeriod = (typeof updateChecks)[number];

export const keepWarmHourChoices = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 24, 48, 72, 168] as const;

export const keepWarmMinuteChoices = [5, 10, 15, 20, 30, 40, 45, 50, 55, 58, 59] as const;

export const engineSubagentLimit = 64;

export const PromptTemplate = z.object({ name: z.string().trim().min(1), text: z.string() });

export type PromptTemplate = z.infer<typeof PromptTemplate>;

export const templateName = /^[a-z0-9][a-z0-9-]*$/;

export const defaultPromptTemplates: PromptTemplate[] = [{ name: 'micro-manage', text: microManage }];

export const Settings = z.object({
  port: z.number().int().min(1).max(65535).default(47800),
  pipeName: z.string().regex(/^\\\\[.?]\\pipe\\/).optional(),
  claudeFolder: z.string().min(1).optional(),
  extensions: z.record(z.string(), z.boolean()).default({}),
  zoom: z.literal(zoomSteps).default(defaultWindowZoom),
  panelZoom: PanelZooms.default({ sidebar: 90, rail: 90, main: 90 }),
  mergeTopBar: z.boolean().default(true),
  tabDesign: z.enum(tabDesigns).default('top-row'),
  colorScheme: ColorScheme.default({ on: false, hue: 0, colors: {} }),
  grouping: Grouping.default('project'),
  sessionSort: SessionSort.default({ by: 'activity', direction: 'desc' }),
  projectSort: ProjectSort.default('name'),
  flairs: Flairs.default({}),
  sessionsPerProject: z.union([z.number().int().min(1).max(50), z.literal('all')]).default(5),
  showArchived: z.boolean().default(false),
  filterMode: FilterMode.default('both'),
  filterActive: z.boolean().default(false),
  filterUnread: z.boolean().default(false),
  filterTabs: z.boolean().default(false),
  sessionDevices: z.enum(['all', 'this']).default('all'),
  newSessionDevicesOff: z.array(z.string().min(1).max(100)).max(100).default([]),
  listSorts: z.record(z.string(), ListSort).default({}),
  defaultTranscriptView: TranscriptView.default('normal'),
  proseWidth: ProseWidth.default('text'),
  imagePreviewHeight: z.literal(previewHeights).default(400),
  pictureZoomSpeed: z.literal(pictureZoomSpeeds).default(25),
  pathPreviews: z.boolean().default(true),
  chatWrap: z.boolean().default(true),
  fileLinkPrompt: z.boolean().default(true),
  harnessCommands: z.boolean().default(true),
  snippetWrap: z.boolean().default(false),
  snippetLineNumbers: z.boolean().default(false),
  spellCheck: z.boolean().default(true),
  screenFacts: z.boolean().default(false),
  activityPhrases: z.array(z.string()).default(defaultActivityPhrases),
  spinnerAnimation: z.enum(liveLooks).default('morph'),
  runningDotAnimation: z.enum(dotLooks).default('morph'),
  taskbarAnimation: z.enum(taskbarLooks).default('morph'),
  glyphWater: z.boolean().default(true),
  glyphWaterLook: z.enum(waterLooks).default('waves-2'),
  thinkingVideo: z.enum(thinkingVideos).default('background'),
  agentsVideo: z.boolean().optional(),
  thinkingVideoFit: z.enum(videoFits).default('fill'),
  thinkingVideoBacking: z.number().int().min(0).max(100).default(40),
  thinkingVideoBackingShape: z.enum(backingShapes).default('box'),
  statusLine: z.array(z.string()).default(defaultStatusLine),
  statusLineRows: z.number().int().min(1).max(statusRowLimit).default(2),
  statusLineLow: z.boolean().default(true),
  moduleOptions: z.record(z.string(), z.record(z.string(), z.string())).default({}),
  moduleSizes: z.record(z.string(), z.enum(moduleSizes)).default({}),
  railLayout: RailLayout.default(defaultRailLayout),
  railTree: RailTree.optional(),
  scrollBars: z.record(z.string(), z.enum(scrollBars)).default({}),
  defaultModel: z.string().min(1).default(lastUsedChoice),
  defaultEffort: z.enum([claudeCodeChoice, lastUsedChoice, ...effortLevels]).default(lastUsedChoice),
  defaultPermissionMode: z.enum([claudeCodeChoice, lastUsedChoice, ...permissionModes]).default(lastUsedChoice),
  autoCompactWindow: CompactWindow.default(defaultCompactWindow),
  subagentLimit: z.number().int().min(1).optional(),
  defaultShell: Shell.default('powershell'),
  riderPath: z.string().min(1).nullable().default(null),
  keepGoingMinutes: z.number().int().min(1).max(240).default(10),
  keepGoingPrompt: z.string().trim().min(1).default(defaultKeepGoingPrompt),
  keepWarmHours: z.number().int().min(1).max(168).default(10),
  keepWarmMinutes: z.number().int().min(1).max(59).default(55),
  promptTemplates: z.array(PromptTemplate).default(defaultPromptTemplates),
  sessionNames: z.boolean().default(true),
  sessionNameModel: z.string().trim().min(1).default('haiku'),
  agentSearch: z.object({ model: z.string().trim().min(1), effort: z.enum(effortLevels) }).default({ model: 'sonnet', effort: 'medium' }),
  updateCheck: z.enum(updateChecks).default('day'),
  updateCheckAtStart: z.boolean().default(true),
  extensionSettings: z.record(z.string(), z.record(z.string(), z.unknown())).default({}),
  devices: DevicesSettings.default(DevicesSettings.parse({})),
  deviceLooks: z.record(DeviceId, DeviceLook).default({}),
  devicePort: z.number().int().min(1).max(65535).default(devicePortDefault),
});

export type Settings = z.infer<typeof Settings>;

export const defaultSettings: Settings = Settings.parse({});

export type RefusedSetting = { key: string; value: unknown; problem: string };

export function settingsFrom(given: Record<string, unknown>): { settings: Settings; refused: RefusedSetting[] } {
  const shape: Record<string, z.ZodType> = Settings.shape;
  const refused: RefusedSetting[] = [];
  for (const [key, value] of Object.entries(given)) {
    const parsed = Object.hasOwn(shape, key) ? shape[key]?.safeParse(value) : undefined;
    if (parsed !== undefined && !parsed.success) refused.push({ key, value, problem: parsed.error.issues.map((issue) => `${[key, ...issue.path].join('.')}: ${issue.message}`).join('; ') });
  }
  return { settings: Settings.parse(Object.fromEntries(Object.entries(given).filter(([key]) => !refused.some((item) => item.key === key)))), refused };
}

export const isDefault = (key: keyof Settings, value: unknown): boolean => JSON.stringify(value) === JSON.stringify(defaultSettings[key]);

export const handEditKeys = ['port', 'pipeName', 'claudeFolder', 'devicePort'] as const;

export type PageSettings = Omit<Settings, (typeof handEditKeys)[number]>;

export type PageKey = keyof PageSettings;

export const pageKeys = Object.keys(Settings.shape).filter((key): key is PageKey => !(handEditKeys as readonly string[]).includes(key));

export function pageSettings(settings: Settings): PageSettings {
  const { port: _port, pipeName: _pipeName, claudeFolder: _claudeFolder, devicePort: _devicePort, ...page } = settings;
  return page;
}

export function flairOn(settings: Pick<Settings, 'flairs' | 'grouping'>, flair: Flair): boolean {
  return settings.flairs[flair] ?? (flair === 'project' ? settings.grouping !== 'project' : flair !== 'created' && flair !== 'device');
}

export function agentsVideoOn(settings: Pick<Settings, 'agentsVideo' | 'thinkingVideo'>): boolean {
  return settings.agentsVideo ?? settings.thinkingVideo !== 'off';
}

export function offExtensions(settings: Settings): string[] {
  return Object.entries(settings.extensions)
    .filter(([, on]) => !on)
    .map(([name]) => name);
}
