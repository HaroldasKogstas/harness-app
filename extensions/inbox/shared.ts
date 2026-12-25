import { defineShared, ListSort, z, type SessionState, type SortValue } from '@harness/extension-api';

export const muteForever = 8_640_000_000_000_000;

export const keepMs = 30 * 24 * 60 * 60 * 1000;

export const kinds = ['permission', 'question', 'plan', 'finished', 'error', 'prompt', 'limit', 'forecast', 'harness'] as const;

export type Kind = (typeof kinds)[number];

export const kindNames: Record<Kind, string> = { permission: 'Permission', question: 'Question', plan: 'Plan', finished: 'Finished', error: 'Error', prompt: 'Prompt', limit: 'Limit reached', forecast: 'Limit forecast', harness: 'Harness' };

export const alertKinds: readonly Kind[] = ['permission', 'question', 'plan', 'finished', 'error', 'limit'];

export const otherKinds: readonly Kind[] = ['limit', 'forecast', 'harness'];

export const waitKinds: readonly Kind[] = ['permission', 'question', 'plan'];

export function countsOnPeer(state: SessionState, now: number): boolean {
  if (state.unread === true) return state.turnEnd === null || state.turnEnd >= now - keepMs;
  return state.state === 'needs-you' && state.viewing !== true && state.waitRead !== true && waitKinds.some((kind) => kind === state.needs?.kind);
}

export const blockKinds: readonly Kind[] = ['permission', 'question', 'plan', 'error'];

export const turnStarts = ['prompt', 'command', 'task', 'handback', 'message', 'monitor', 'scheduled', 'other', 'unknown'] as const;

export const chips = ['all', 'needs-you', 'finished', 'errors', 'prompts', 'other'] as const;

export type Chip = (typeof chips)[number];

export const chipNames: Record<Chip, string> = { all: 'All', 'needs-you': 'Needs you', finished: 'Finished', errors: 'Errors', prompts: 'Prompts', other: 'Other' };

export const chipKinds: Record<Exclude<Chip, 'all' | 'needs-you'>, readonly string[]> = { finished: ['finished'], errors: ['error'], prompts: ['prompt'], other: ['limit', 'forecast', 'harness'] };

export const Filters = z.object({ chip: z.enum(chips), unread: z.boolean(), offProjects: z.array(z.string()), noProjects: z.boolean() });

export type Filters = z.infer<typeof Filters>;

export const PageState = Filters.extend({ scroll: z.number().optional(), limit: z.number().int().min(1).optional(), row: z.string().optional() });

export type PageState = z.infer<typeof PageState>;

export const defaultFilters: Filters = { chip: 'all', unread: false, offProjects: [], noProjects: false };

const State = z.object({
  state: z.enum(['needs-you', 'running', 'idle']),
  needs: z.object({ kind: z.enum(['permission', 'question', 'plan', 'error', 'cut-off']), detail: z.string().nullable() }).nullable(),
  tasks: z.boolean(),
  busy: z.boolean(),
  turnEnd: z.number().nullable(),
  unread: z.boolean().optional(),
});

export const Row = z.object({
  id: z.number().int(),
  kind: z.enum(kinds),
  sessionId: z.string().nullable(),
  at: z.number(),
  text: z.string(),
  open: z.boolean(),
  outcome: z.string().nullable(),
  unread: z.boolean(),
  late: z.boolean(),
  turnStart: z.enum(turnStarts).nullable(),
  target: z.string().nullable(),
  project: z.object({ name: z.string(), path: z.string() }).nullable(),
  name: z.string(),
  sessions: z.array(z.string()),
  counts: z.object({ files: z.number(), added: z.number(), removed: z.number() }).nullable(),
  state: State.nullable(),
  moreUnread: z.number().int().optional(),
});

export type Row = z.infer<typeof Row>;

export const eventSorts: Record<string, (row: Row) => SortValue> = { time: (row) => row.at, session: (row) => row.name, project: (row) => row.project?.name ?? null, kind: (row) => kindNames[row.kind] };

export const List = z.object({
  waiting: z.array(Row),
  list: z.array(Row),
  more: z.boolean(),
  projects: z.array(z.object({ path: z.string(), name: z.string(), sessions: z.number() })),
});

export type List = z.infer<typeof List>;

export const ListRequest = z.object({ filters: Filters, limit: z.number().int().min(1), sort: ListSort.nullable().optional() });

export const Marked = z.object({ sessions: z.array(z.string()), events: z.array(z.number().int()), count: z.number().int().optional() });

export type Marked = z.infer<typeof Marked>;

export const soundKinds = ['permission', 'question', 'plan', 'finished', 'error', 'limit'] as const;

export type SoundKind = (typeof soundKinds)[number];

export const Alert = z.object({
  run: z.string(),
  seq: z.number().int(),
  id: z.number().int(),
  kind: z.enum(soundKinds),
  sessionId: z.string().nullable(),
  project: z.string().nullable(),
  name: z.string(),
  text: z.string(),
  at: z.number(),
  seen: z.boolean(),
  elsewhere: z.boolean(),
  unimportant: z.boolean(),
  mutedSession: z.boolean(),
  quiet: z.boolean(),
  late: z.boolean(),
  reminder: z.boolean(),
  away: z.boolean(),
  focused: z.boolean(),
  open: z.boolean(),
  target: z.string().nullable(),
  device: z.string().optional(),
});

export type Alert = z.infer<typeof Alert>;

export const peerNotice = (device: string, sessionId: string | null): string => `${device}:${sessionId ?? 'limits'}`;

export const audioTypes = ['wav', 'mp3', 'ogg', 'flac', 'm4a'] as const;

export const BuiltInSound = z.object({ id: z.string(), name: z.string(), file: z.string() });

export type BuiltInSound = z.infer<typeof BuiltInSound>;

export const alertResults = ['queued', 'merged', 'muted', 'off', 'seen', 'late', 'unimportant', 'session-muted', 'quiet', 'stale', 'played', 'failed', 'no-file'] as const;

export type AlertResult = (typeof alertResults)[number];

export const shared = defineShared({
  about: { title: 'Inbox and Alerts', adds: 'The Inbox page, the Alert sounds, the Windows notifications, and the Audio settings.' },
  settings: {
    soundFolder: z.string().min(1).optional(),
    volume: z.number().int().min(0).max(100).optional(),
    sounds: z.object(Object.fromEntries(soundKinds.map((kind) => [kind, z.boolean()])) as Record<SoundKind, z.ZodBoolean>).partial().optional(),
    notifications: z.object(Object.fromEntries(soundKinds.map((kind) => [kind, z.boolean()])) as Record<SoundKind, z.ZodBoolean>).partial().optional(),
    soundPicks: z.object(Object.fromEntries(soundKinds.map((kind) => [kind, z.string().min(1)])) as Record<SoundKind, z.ZodString>).partial().optional(),
    agentSessions: z.boolean().optional(),
  },
  data: {
    alerts: { scope: 'all', schema: z.array(Alert) },
    muted: { scope: 'all', schema: z.number().nullable() },
    heard: { scope: 'all', schema: z.object({ run: z.string(), seq: z.number().int() }) },
    viewing: { scope: 'all', schema: z.array(z.string()) },
    changes: { scope: 'all', schema: z.number().int() },
    unread: { scope: 'all', schema: z.number().int() },
    view: { scope: 'key', schema: List },
    last: { scope: 'all', schema: Filters.nullable() },
  },
  actions: {
    list: { input: ListRequest, output: List, read: true },
    remember: { input: Filters, output: z.object({}) },
    mark: { input: z.object({ sessionId: z.string(), action: z.enum(['read', 'unread', 'completed']) }), output: z.object({}) },
    markAll: { input: z.object({}), output: Marked },
    undoMarkAll: { input: Marked, output: z.object({}) },
    markEvent: { input: z.object({ id: z.number().int(), read: z.boolean() }), output: z.object({}) },
    readNewestLimit: { input: z.object({}), output: z.object({}) },
    soundFiles: { input: z.object({ folder: z.string().nullable(), kind: z.enum(soundKinds), pick: z.string().nullable().optional() }), output: z.object({ files: z.array(z.string()), missing: z.boolean() }) },
    soundChoices: { input: z.object({ folder: z.string().nullable(), kind: z.enum(soundKinds), pick: z.string().nullable().optional() }), output: z.object({ builtIn: z.array(BuiltInSound), files: z.array(z.string()), random: z.array(z.string()), picked: z.object({ files: z.array(z.string()), missing: z.boolean() }) }) },
    openFolder: { input: z.object({ folder: z.string().nullable(), kind: z.enum(soundKinds) }), output: z.object({ path: z.string() }) },
    alerted: { input: z.object({ run: z.string(), seq: z.number().int(), result: z.enum(alertResults), file: z.string().optional() }), output: z.object({}) },
    mute: { input: z.object({ on: z.boolean(), minutes: z.number().positive().nullable().optional() }), output: z.object({ until: z.number().nullable() }) },
  },
});
