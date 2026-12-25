import { defineShared, ListSort, z } from '@harness/extension-api';

export const shows = ['all', 'sent', 'drafts'] as const;

export const promptSorts = ['date', 'project', 'session', 'length'] as const;

export type PromptSort = (typeof promptSorts)[number];

export const defaultSort: ListSort = { by: 'date', direction: 'desc' };

export const Filters = z.object({ show: z.enum(shows), first: z.boolean(), commands: z.boolean(), offProjects: z.array(z.string()), noProjects: z.boolean(), text: z.string() });

export type Filters = z.infer<typeof Filters>;

export const defaultFilters: Filters = { show: 'all', first: false, commands: false, offProjects: [], noProjects: false, text: '' };

export const PageState = Filters.extend({ scroll: z.number(), open: z.array(z.string()).optional(), row: z.string().optional() });

export type PageState = z.infer<typeof PageState>;

export const places = ['sent', 'tab', 'closed-tab', 'session', 'stash', 'kept'] as const;

export const Row = z.object({
  key: z.string(),
  place: z.enum(places),
  text: z.string(),
  sessionId: z.string().nullable(),
  uuid: z.string().nullable(),
  session: z.string().nullable(),
  listed: z.boolean(),
  project: z.object({ path: z.string(), name: z.string() }).nullable(),
  time: z.number().nullable(),
  first: z.boolean(),
});

export type Row = z.infer<typeof Row>;

export const sessionLabel = (row: Pick<Row, 'sessionId' | 'session' | 'listed'>): string => (row.sessionId === null ? 'New Session' : row.listed ? (row.session ?? row.sessionId.slice(0, 8)) : 'Deleted Session');

export const Group = z.object({ at: z.number().int(), label: z.string(), count: z.number().int(), newest: z.number().optional() });

export type Group = z.infer<typeof Group>;

export const ListRequest = z.object({ filters: Filters, sort: ListSort, from: z.number().int().min(0), count: z.number().int().min(1).max(500), fresh: z.boolean() });

export type ListRequest = z.infer<typeof ListRequest>;

export const ListAnswer = z.object({
  version: z.number().int(),
  total: z.number().int(),
  sent: z.number().int(),
  drafts: z.number().int(),
  from: z.number().int(),
  rows: z.array(Row),
  groups: z.array(Group),
  projects: z.array(z.object({ path: z.string(), name: z.string(), sessions: z.number().int() })),
});

export type ListAnswer = z.infer<typeof ListAnswer>;

export const shared = defineShared({
  about: { title: 'Prompts', adds: 'The Prompts page.' },
  data: {
    changes: { scope: 'all', schema: z.number() },
  },
  actions: {
    list: { input: ListRequest, output: ListAnswer, read: true },
  },
});
