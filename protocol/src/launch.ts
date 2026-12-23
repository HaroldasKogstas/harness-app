import { z } from 'zod';
import { CompactWindow } from './compact.ts';

export const effortLevels = ['low', 'medium', 'high', 'xhigh', 'max'] as const;

export const permissionModes = ['default', 'acceptEdits', 'bypassPermissions', 'plan', 'dontAsk', 'auto'] as const;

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
  ...StartChoices.shape,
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

export function heldDefaults(state: NewSessionState): EngineDefaults | null {
  if (state.held === undefined || state.held.folder !== state.folder) return null;
  const { folder: _folder, ...held } = state.held;
  return held;
}

export function keptHeld(old: NewSessionState, next: NewSessionState): NewSessionState {
  if (old.held === undefined || next.held !== undefined) return next;
  return { ...next, folder: next.folder ?? old.folder, held: old.held };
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

export type Ask = { kind: 'trust'; project: string } | { kind: 'unity'; project: string } | { kind: 'error'; text: string } | { kind: 'wait'; text: string } | StartAsk;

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
