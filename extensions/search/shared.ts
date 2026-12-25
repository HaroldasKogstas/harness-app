import { AgentSearchRunSchema, allSearchFilters, allTime, DateRangeSchema, defineShared, searchKinds, searchSorts, SearchFiltersSchema, SearchListRequestSchema, z } from '@harness/extension-api';

export const Choices = z.object({ scope: z.array(z.enum(searchKinds)), sort: z.enum(searchSorts), reversed: z.boolean(), filters: SearchFiltersSchema, noProjects: z.boolean(), date: DateRangeSchema, typos: z.boolean().optional(), ranked: z.boolean().optional(), best: z.boolean().optional(), device: z.string().max(100).optional() });

export type Choices = z.infer<typeof Choices>;

export const defaultChoices: Choices = { scope: [...searchKinds], sort: 'match', reversed: false, filters: allSearchFilters, noProjects: false, date: allTime, typos: true, ranked: true, best: true };

export function upgraded<T extends Choices>(choices: T): T {
  if (choices.best === true) return choices;
  return { ...choices, sort: choices.sort === 'activity' && !choices.reversed ? 'match' : choices.sort, ranked: true, best: true };
}

export const PageState = Choices.extend({ main: z.string(), name: z.string(), scroll: z.number(), parts: z.number().int().min(1), row: z.string().max(100).optional(), agent: z.boolean().optional(), ask: z.string().optional() });

export type PageState = z.infer<typeof PageState>;

const Snippet = z.object({ kind: z.enum(searchKinds), text: z.string(), marks: z.array(z.tuple([z.number(), z.number()])), sidePath: z.boolean(), uuid: z.string().optional() });

const BaseResult = z.object({
  sessionId: z.string(),
  origin: z.enum(['app', 'cli', 'rider', 'harness']),
  name: z.string().nullable(),
  archived: z.boolean(),
  unimportant: z.boolean(),
  project: z.object({ name: z.string(), path: z.string() }).nullable(),
  lastActivity: z.number().nullable(),
  created: z.number().nullable(),
  length: z.number(),
  size: z.number(),
  hits: z.number(),
  snippets: z.array(Snippet),
  match: z.object({ score: z.number(), why: z.string() }).optional(),
  weak: z.boolean().optional(),
  lacks: z.array(z.string()).optional(),
});

const Result = BaseResult.extend({ forks: z.array(BaseResult).optional() });

export const List = z.object({ results: z.array(Result), total: z.number(), weak: z.number().optional(), near: z.number().optional(), top: z.number().optional(), typos: z.array(z.object({ term: z.string(), words: z.array(z.string()) })).optional(), resultProjects: z.number(), part: z.number(), projects: z.array(z.object({ path: z.string(), name: z.string(), sessions: z.number() })) });

export const DeviceAnswer = z.union([
  z.object({ state: z.literal('ok'), list: z.object({ results: z.array(BaseResult), total: z.number(), weak: z.number(), near: z.number(), top: z.number().nullable(), resultProjects: z.number() }) }),
  z.object({ state: z.enum(['refused', 'silent', 'off']) }),
]);

export type DeviceAnswer = z.infer<typeof DeviceAnswer>;

export const shared = defineShared({
  about: { title: 'Search', adds: 'The Search page. The Sidebar filter and Find in a chat stay.' },
  data: {
    progress: { scope: 'all', schema: z.object({ building: z.boolean(), done: z.number(), total: z.number(), down: z.boolean().optional() }) },
    last: { scope: 'all', schema: Choices.nullable() },
    changes: { scope: 'all', schema: z.number() },
    agent: { scope: 'all', schema: AgentSearchRunSchema },
  },
  actions: {
    list: { input: SearchListRequestSchema, output: List, read: true },
    device: { input: z.object({ device: z.string().max(100), request: SearchListRequestSchema }), output: DeviceAnswer },
    remember: { input: Choices, output: z.object({}) },
    agentFind: { input: z.object({ prompt: z.string().trim().min(1) }), output: z.object({}) },
    agentStop: { input: z.object({}), output: z.object({}) },
  },
});
