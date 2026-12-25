import { defineShared, z } from '@harness/extension-api';

export const ranges = ['today', '7d', '30d', 'month', 'year', 'all', 'custom'] as const;
export const pers = ['day', 'week', 'month', 'year'] as const;
export const stacks = ['model', 'model-effort', 'project', 'origin', 'token-type', 'subagent'] as const;
export const stackChoices = ['model', 'device', 'model-effort', 'project', 'origin', 'token-type', 'subagent'] as const;

export const wordCounts = ['words', 'chars', 'messages'] as const;
export const wordSources = ['you', 'claude', 'all'] as const;

export const WordChoices = z.object({
  range: z.enum(ranges),
  from: z.number().nullable(),
  to: z.number().nullable(),
  per: z.enum(pers),
  count: z.enum(wordCounts),
  source: z.enum(wordSources),
});

export type WordChoices = z.infer<typeof WordChoices>;

export const defaultWordChoices: WordChoices = { range: '30d', from: null, to: null, per: 'day', count: 'words', source: 'all' };

export const Choices = z.object({
  range: z.enum(ranges),
  from: z.number().nullable(),
  to: z.number().nullable(),
  per: z.enum(pers),
  stackBy: z.enum(stackChoices),
  measure: z.enum(['tokens', 'cost']),
  words: WordChoices.optional(),
});

export type Choices = z.infer<typeof Choices>;

export const defaultChoices: Choices = { range: '30d', from: null, to: null, per: 'day', stackBy: 'model', measure: 'tokens' };

export const Limit = z.object({
  limit: z.string(),
  name: z.string(),
  percent: z.number(),
  resetsAt: z.number().nullable(),
  asOf: z.number(),
  source: z.enum(['usage-run', 'rate-limit-event', 'app-history']),
  forecast: z.object({ percentAtReset: z.number(), reachesAt: z.number().nullable() }).nullable(),
  applies: z.boolean().optional(),
});

export type Limit = z.infer<typeof Limit>;

const Sum = { tokens: z.number(), cost: z.number() };

export const Sums = z.object({
  buckets: z.array(z.object({ start: z.number(), stack: z.string(), ...Sum })),
  projects: z.array(z.object({ project: z.string().nullable(), ...Sum, last: z.number() })),
  sessions: z.array(z.object({ sessionId: z.string(), name: z.string().nullable(), project: z.string().nullable(), deleted: z.boolean(), ...Sum, last: z.number() })),
  noPrice: z.array(z.string()),
});

export type Sums = z.infer<typeof Sums>;

const WordTally = z.object({ words: z.number(), chars: z.number(), messages: z.number() });

export const WordSums = z.object({ buckets: z.array(z.object({ start: z.number(), you: WordTally, claude: WordTally })) });

export type WordSums = z.infer<typeof WordSums>;

const session = z.object({ sessionId: z.string(), name: z.string().nullable() });

export const Stats = z.object({
  heatmap: z.array(z.object({ day: z.number(), tokens: z.number(), cost: z.number() })),
  streaks: z.object({ current: z.number(), longest: z.number(), activeDays: z.number() }),
  sessionsByOrigin: z.record(z.string(), z.number()),
  promptsByOrigin: z.record(z.string(), z.number()),
  workMs: z.number(),
  peakHour: z.number().nullable(),
  linesByProject: z.array(z.object({ project: z.string().nullable(), added: z.number(), removed: z.number() })),
  models: z.array(z.object({ model: z.string(), tokens: z.number(), share: z.number() })),
  favoriteModel: z.string().nullable(),
  efforts: z.array(z.object({ effort: z.string(), share: z.number() })),
  fastShare: z.number(),
  cacheShare: z.number(),
  averageContext: z.number(),
  tools: z.array(z.object({ name: z.string(), calls: z.number() })),
  subagents: z.number(),
  webSearches: z.number(),
  webFetches: z.number(),
  compactions: z.object({ manual: z.number(), auto: z.number() }),
  apiErrors: z.array(z.object({ error: z.string(), count: z.number() })),
  limitHits: z.number(),
  records: z.object({
    biggestDay: z.object({ day: z.number(), tokens: z.number() }).nullable(),
    longestSession: session.extend({ workMs: z.number() }).nullable(),
    costliestSession: session.extend({ cost: z.number() }).nullable(),
  }),
  limitHistory: z.array(z.object({ limit: z.string(), name: z.string(), end: z.number(), percent: z.number() })),
  weights: z.object({ context: z.number(), replies: z.number(), hours: z.array(z.number()).length(24) }).optional(),
});

export type Stats = z.infer<typeof Stats>;

const Amount = z.object({ tokens: z.number(), cost: z.number() });

export const Summary = z.object({ today: Amount, week: Amount, month: Amount, year: Amount, total: Amount, heatmap: z.array(z.object({ day: z.number(), tokens: z.number(), cost: z.number() })) });

export type Summary = z.infer<typeof Summary>;

export const SessionTotals = z.object({
  input: z.number(),
  output: z.number(),
  cached: z.number(),
  total: z.number(),
  cost: z.number(),
  noPrice: z.array(z.string()),
  workMs: z.number(),
  linesAdded: z.number(),
  linesRemoved: z.number(),
});

export type SessionTotals = z.infer<typeof SessionTotals>;

export const modelColorCount = 9;

export const shared = defineShared({
  about: { title: 'Stats', adds: 'The Stats page, and the activity on the New Session page.' },
  settings: {
    monthlyPlanFee: z.number().positive().optional(),
    modelColors: z
      .array(z.string().regex(/^#[0-9a-f]{6}$/i).nullable())
      .max(modelColorCount)
      .optional(),
    pcs: z.array(z.string().max(100)).max(50).optional(),
  },
  data: {
    limits: { scope: 'all', schema: z.array(Limit) },
    ranks: { scope: 'all', schema: z.object({ models: z.array(z.string()), projects: z.array(z.string()) }) },
    fill: { scope: 'all', schema: z.object({ filling: z.boolean(), done: z.number(), total: z.number(), partialBefore: z.number().nullable(), version: z.number() }) },
    lastChoices: { scope: 'all', schema: Choices.nullable() },
    summary: { scope: 'all', schema: Summary },
  },
  actions: {
    sums: { input: z.object({ from: z.number(), to: z.number(), per: z.enum(pers), stackBy: z.enum(stacks) }), output: Sums, read: true },
    wordSums: { input: z.object({ from: z.number(), to: z.number(), per: z.enum(pers) }), output: WordSums, read: true },
    remember: { input: Choices, output: z.object({}) },
    stats: { input: z.object({ from: z.number(), to: z.number() }), output: Stats, read: true },
    session: { input: z.object({ sessionId: z.string() }), output: SessionTotals.extend({ limits: z.array(Limit) }), read: true },
  },
});
