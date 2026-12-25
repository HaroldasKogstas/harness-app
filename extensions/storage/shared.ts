import { defineShared, z } from '@harness/extension-api';

export const origins = ['app', 'cli', 'rider', 'harness'] as const;

export const Filters = z.object({
  inactiveDays: z.union([z.literal(30), z.literal(60), z.literal(90)]).nullable(),
  mark: z.enum(['any', 'archived', 'unimportant']),
  project: z.string().nullable(),
  folderGone: z.boolean(),
  origins: z.array(z.enum(origins)),
  device: z.string().max(100).optional(),
});

export type Filters = z.infer<typeof Filters>;

export const defaultFilters: Filters = { inactiveDays: 30, mark: 'any', project: null, folderGone: false, origins: [...origins] };

export const Row = z.object({
  sessionId: z.string(),
  name: z.string().nullable(),
  project: z.object({ name: z.string(), path: z.string(), folderGone: z.boolean() }).nullable(),
  origin: z.enum(origins),
  lastActivity: z.number().nullable(),
  created: z.number().nullable(),
  size: z.number(),
  archived: z.boolean(),
  unimportant: z.boolean(),
  leftOut: z.string().nullable(),
});

export type Row = z.infer<typeof Row>;

const Plan = z.object({
  sessions: z.array(z.object({ sessionId: z.string(), name: z.string().nullable(), refused: z.string().nullable(), warnings: z.array(z.string()), files: z.array(z.object({ path: z.string(), size: z.number() })), size: z.number() })),
  count: z.number(),
  size: z.number(),
});

const Result = z.object({ moved: z.array(z.string()), kept: z.array(z.object({ sessionId: z.string(), reason: z.string() })), size: z.number() });

export const FolderRow = z.object({ path: z.string(), branch: z.string().nullable(), size: z.number(), maker: z.enum(['harness', 'app', 'you']).nullable() });

export type FolderRow = z.infer<typeof FolderRow>;

export const DiskView = z.object({
  projects: z.array(z.object({ path: z.string(), name: z.string(), folderSize: z.number().nullable(), walkedAt: z.number().nullable(), sessionSize: z.number(), insideOf: z.string().nullable(), folders: z.array(FolderRow) })),
  totals: z.object({ folders: z.number(), sessions: z.number() }),
  lastWalk: z.number().nullable(),
  walking: z.boolean(),
  sessionsRead: z.boolean(),
});

export type DiskView = z.infer<typeof DiskView>;

export const harnessParts = ['side-store', 'search-index', 'builds', 'copies', 'terminal-output', 'attachments', 'logs'] as const;

const HarnessSizes = z.array(z.object({ part: z.enum(harnessParts), size: z.number() }));

export type HarnessSizes = z.infer<typeof HarnessSizes>;

export const shared = defineShared({
  about: { title: 'Storage', adds: 'The Storage page.' },
  data: { last: { scope: 'all', schema: Filters.nullable() }, disk: { scope: 'all', schema: DiskView } },
  actions: {
    list: { input: z.object({}), output: z.array(Row), read: true },
    plan: { input: z.object({ sessionIds: z.array(z.string()) }), output: Plan, read: true },
    run: { input: z.object({ sessionIds: z.array(z.string()) }), output: Result },
    remember: { input: Filters, output: z.object({}) },
    refresh: { input: z.object({}), output: z.object({}) },
    harnessData: { input: z.object({}), output: HarnessSizes, read: true },
  },
});
