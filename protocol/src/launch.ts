import { z } from 'zod';
import { CompactWindow } from './compact.ts';
import { DeviceId, RemoteFolder } from './devices.ts';
import { homeOf, seenFrom, type Networks } from './network-paths.ts';

export const effortLevels = ['low', 'medium', 'high', 'xhigh', 'max'] as const;

export const permissionModes = ['default', 'acceptEdits', 'bypassPermissions', 'plan', 'dontAsk', 'auto'] as const;

const modeWords: Readonly<Record<string, readonly [name: string, note: string]>> = {
  default: ['manual', 'Asks before each tool that your rules do not allow'],
  acceptEdits: ['accept edits', 'Edits files without a question, and asks for the rest'],
  bypassPermissions: ['bypass permissions', 'Runs each tool with no question and no check'],
  plan: ['plan', 'Reads and makes a plan, and changes nothing'],
  dontAsk: ["don't ask", 'Never asks, and refuses what your rules do not allow'],
  auto: ['auto', 'A check allows or refuses each action, so it seldom asks'],
};

export const signInStep = 'Sign in, then send your Prompt again.';

export const needsSignIn = (reason: string): boolean => reason.includes(signInStep) || reason.includes('claude auth login');

export const scratchFolderName = 'harness-scratch';

export function folderLabel(folder: string): string {
  const name = folder.split(/[\\/]/).filter(Boolean).at(-1) ?? folder;
  return name === scratchFolderName ? 'No folder' : name;
}

export const modeName = (mode: string): string => modeWords[mode]?.[0] ?? mode;

export const modeNote = (mode: string): string => modeWords[mode]?.[1] ?? '';

export const fileLinkPrompt =
  'You run inside the Harness, a desktop app for Claude Code Sessions. The Harness turns a file path in your reply into a link that the user can click, when the file or folder exists. When you name a file or a folder for the user, write its full real path, or a path relative to the working directory, in an inline code span of its own. Do not shorten the path, and do not put a placeholder or an environment variable such as %TEMP% in it.';

export type AccountStatus = { signedIn: boolean | null; email: string | null; organization: string | null; plan: string | null; error: string | null };

export type EngineFacts ={ version: string | null; account: { email: string | null; organization: string | null; plan: string | null } | null; model: string | null; effort: string | null; permissionMode: string | null; defaultShell: string | null };

export type ClaudeEfforts = { global: string | null; models: Record<string, string> };

export type EngineDefaults = { model: string | null; effort: string | null; permissionMode: string | null; claudeEfforts?: ClaudeEfforts };

export type ModelRow = { id: string; name: string; note: string };

export type ModelList = { top: ModelRow[]; more: ModelRow[]; resolve: Record<string, string> };

export const noModels: ModelList = { top: [], more: [], resolve: {} };

export const plainModel = (value: string, resolve: Readonly<Record<string, string>> = {}): string => (Object.hasOwn(resolve, value) ? resolve[value] : undefined) ?? value.replace(/\[[^\]]*\]$/, '').replace(/-\d{8}$/, '');

export const modelName = (value: string, models: ModelList): string => {
  const id = plainModel(value, models.resolve);
  return [...models.top, ...models.more].find((row) => row.id === id)?.name ?? value;
};

const versionOf = (key: string, prefix: string): number[] => key.slice(prefix.length).split('-').map(Number);

function newerVersion(a: readonly number[], b: readonly number[]): boolean {
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    const step = (a[index] ?? 0) - (b[index] ?? 0);
    if (step !== 0) return step > 0;
  }
  return false;
}

export function modelEffort(model: string, efforts: Readonly<Record<string, string>>, models: ModelList): string | null {
  const id = plainModel(model, models.resolve);
  if (Object.hasOwn(efforts, id)) return efforts[id] ?? null;
  if (Object.hasOwn(models.resolve, model) || id.startsWith('claude-')) return null;
  const prefix = `claude-${id}-`;
  let best: string | null = null;
  for (const key of Object.keys(efforts)) if (key.startsWith(prefix) && (best === null || newerVersion(versionOf(key, prefix), versionOf(best, prefix)))) best = key;
  return best === null ? null : (efforts[best] ?? null);
}

export function effortFor(model: string | null, defaults: EngineDefaults, models: ModelList): string | null {
  const claude = defaults.claudeEfforts;
  if (claude === undefined || model === null) return defaults.effort;
  return modelEffort(model, claude.models, models) ?? claude.global;
}

export const StartChoices = z.object({
  keepGoing: z.boolean().optional().catch(undefined),
  keepWarm: z
    .object({ hours: z.number().min(1 / 60).max(168).optional(), minutes: z.number().int().min(1).max(59).optional() })
    .optional()
    .catch(undefined),
  remoteControl: z.object({ name: z.string().trim().min(1).max(200).optional() }).optional().catch(undefined),
  compactWindow: CompactWindow.optional().catch(undefined),
});

export type StartChoices = z.infer<typeof StartChoices>;

export const AwayPlace = z.object({
  device: DeviceId,
  folder: RemoteFolder.nullable().catch(null),
  worktreeFolder: RemoteFolder.nullable().catch(null),
  extraFolders: z.array(RemoteFolder).max(100).catch([]),
});

export type AwayPlace = z.infer<typeof AwayPlace>;

export const NewSessionState = z.object({
  folder: z.string().nullable().catch(null),
  name: z.string().catch(''),
  extraFolders: z.array(z.string()).catch([]),
  model: z.string().nullable().catch(null),
  effort: z.string().nullable().catch(null),
  permissionMode: z.string().nullable().catch(null),
  worktree: z.boolean().catch(false),
  worktreeFolder: z.string().nullable().catch(null),
  runStart: z.boolean().catch(true),
  mode: z.enum(['claude', 'terminal']).catch('claude'),
  command: z.string().catch(''),
  continue: z.boolean().optional().catch(undefined),
  incognito: z.boolean().optional().catch(undefined),
  ...StartChoices.shape,
  away: AwayPlace.optional().catch(undefined),
  moved: z.object({ to: z.string().nullable(), left: AwayPlace.optional() }).optional().catch(undefined),
  held: z
    .object({
      folder: z.string(),
      model: z.string().nullable(),
      effort: z.string().nullable(),
      permissionMode: z.string().nullable(),
      claudeEfforts: z.object({ global: z.string().nullable(), models: z.record(z.string(), z.string()) }).optional(),
    })
    .optional()
    .catch(undefined),
});

export type NewSessionState = z.infer<typeof NewSessionState>;

export const heldFolder = ({ folder, away }: Pick<NewSessionState, 'folder' | 'away'>): string | null => (away === undefined ? folder : `${away.device}:${away.folder ?? ''}`);

export function heldDefaults(state: NewSessionState): EngineDefaults | null {
  if (state.held === undefined || state.held.folder !== heldFolder(state)) return null;
  const { folder: _folder, ...held } = state.held;
  return held;
}

export function keptHeld(old: NewSessionState, next: NewSessionState): NewSessionState {
  if (old.held === undefined || next.held !== undefined) return next;
  return { ...next, folder: next.folder ?? old.folder, held: old.held };
}

export function stateThere({ away, moved: _moved, ...state }: NewSessionState): NewSessionState {
  if (away === undefined) return state;
  const { device: _device, ...place } = away;
  const held = heldDefaults({ ...state, away });
  return { ...state, ...place, held: held === null || place.folder === null ? undefined : { ...held, folder: place.folder } };
}

export type WorktreeRow = { path: string; name: string; branch: string | null; commit: string | null; main: boolean; off: string | null };

export const claudeCodeChoice = 'claude-code';

export const lastUsedChoice = 'last-used';

export const defaultKeys = ['model', 'effort', 'permissionMode'] as const;

export type DefaultKey = (typeof defaultKeys)[number];

export const defaultSettingKeys = { model: 'defaultModel', effort: 'defaultEffort', permissionMode: 'defaultPermissionMode' } as const;

export function choiceFits(key: DefaultKey, value: string, models: ModelList): boolean {
  if (key === 'effort') return (effortLevels as readonly string[]).includes(value);
  if (key === 'permissionMode') return (permissionModes as readonly string[]).includes(value);
  const rows = [...models.top, ...models.more];
  const id = plainModel(value, models.resolve);
  return rows.length === 0 || rows.some((row) => row.id === id);
}

export const ProjectSettings = z.object({
  startCommand: z.string().nullable(),
  startOnResume: z.boolean(),
  defaultModel: z.string().min(1).nullable().default(null),
  defaultEffort: z.string().min(1).nullable().default(null),
  defaultPermissionMode: z.string().min(1).nullable().default(null),
});

export type ProjectSettings = z.infer<typeof ProjectSettings>;

export const noProjectSettings: ProjectSettings = { startCommand: null, startOnResume: false, defaultModel: null, defaultEffort: null, defaultPermissionMode: null };

export type StartAsk = { kind: 'start'; command: string; folder: string; phase: 'running' | 'failed' | 'slow' | 'blocked'; output: string; code: number | null; reason?: string };

export const LaunchChange = z.object({
  model: z.string().min(1).optional(),
  effort: z.enum(effortLevels).optional(),
  permissionMode: z.enum(permissionModes).optional(),
  additionalDirectories: z.array(z.string()).optional(),
  fastMode: z.boolean().optional(),
});

export type LaunchChange = z.infer<typeof LaunchChange>;

export const ForkStart = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('end') }),
  z.object({ kind: z.literal('latest') }),
  z.object({ kind: z.literal('prompt'), uuid: z.string().min(1) }),
  z.object({ kind: z.literal('turn'), uuid: z.string().min(1) }),
  z.object({ kind: z.literal('message'), uuid: z.string().min(1) }),
]);

export type ForkStart = z.infer<typeof ForkStart>;

export type LaunchOptions = {
  cwd: string;
  model: string | null;
  effort: (typeof effortLevels)[number] | null;
  permissionMode: (typeof permissionModes)[number] | null;
  additionalDirectories: string[];
  title: string | null;
  fastMode?: boolean;
};

export type SessionFacts = {
  launch: { model: string | null; effort: string | null; permissionMode: string | null; fastMode: boolean };
  context: { size: number; lastReplyAt: number | null; cacheAt: number | null } | null;
};

export const emptyNewSession: NewSessionState = { folder: null, name: '', extraFolders: [], model: null, effort: null, permissionMode: null, worktree: false, worktreeFolder: null, runStart: true, mode: 'claude', command: '' };

export type Ask = { on?: string } & ({ kind: 'trust'; project: string } | { kind: 'unity'; project: string } | { kind: 'end-incognito' } | { kind: 'error'; text: string } | { kind: 'wait'; text: string } | StartAsk);

export const awayForm = (device: string, folder: string | null): NewSessionState => ({ ...emptyNewSession, away: { device, folder, worktreeFolder: null, extraFolders: [] } });

export function atHome(state: NewSessionState, networks: Networks): NewSessionState {
  const home = state.away !== undefined || state.incognito === true || state.folder === null ? null : homeOf(state.folder, networks);
  if (home === null || home.device === null) return state;
  const { device, path } = home;
  const seen = (folder: string): string | null => seenFrom(device, homeOf(folder, networks), networks);
  return { ...state, folder: null, worktreeFolder: null, extraFolders: [], away: { device, folder: path, worktreeFolder: state.worktreeFolder === null ? null : seen(state.worktreeFolder), extraFolders: state.extraFolders.flatMap((folder) => seen(folder) ?? []) } };
}

export function newSessionStateOf(state: unknown): NewSessionState {
  const parsed = NewSessionState.safeParse(state ?? {});
  return parsed.success ? parsed.data : emptyNewSession;
}

const oneOf = <T extends string>(list: readonly T[], value: string | null): T | null => (value !== null && (list as readonly string[]).includes(value) ? (value as T) : null);

export function launchOptionsOf(state: NewSessionState, defaults: EngineDefaults, fallbackFolder: string, models: ModelList = noModels): LaunchOptions {
  return {
    cwd: (state.worktree ? null : state.worktreeFolder) ?? state.folder ?? fallbackFolder,
    model: state.model ?? defaults.model,
    effort: oneOf(effortLevels, state.effort) ?? oneOf(effortLevels, effortFor(state.model, defaults, models)),
    permissionMode: oneOf(permissionModes, state.permissionMode) ?? oneOf(permissionModes, defaults.permissionMode),
    additionalDirectories: state.extraFolders.filter((folder) => folder.trim() !== ''),
    title: state.name.trim() === '' ? null : state.name.trim(),
  };
}
