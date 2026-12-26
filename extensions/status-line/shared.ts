import { defineShared, z } from '@harness/extension-api';

const UsageView = z.enum(['five-hour', 'fable-five-hour', 'weekly', 'fable-weekly']);

export type UsageView = z.output<typeof UsageView>;

export const usageViews: ReadonlyArray<{ id: UsageView; limit: string; name: string }> = [
  { id: 'weekly', limit: 'seven_day', name: 'Weekly' },
  { id: 'fable-weekly', limit: 'seven_day_fable', name: 'Fable weekly' },
  { id: 'five-hour', limit: 'five_hour', name: '5-hour' },
  { id: 'fable-five-hour', limit: 'five_hour_fable', name: 'Fable 5-hour' },
];

export const shared = defineShared({
  about: { title: 'Status line', adds: 'Session, Git, Cost, Weekly, Words, and the other Modules in the status line, and Usage in the rail.' },
  data: {
    session: { scope: 'session', schema: z.object({ name: z.string().nullable(), folder: z.string().nullable() }).nullable() },
    git: {
      scope: 'session',
      schema: z.object({ branch: z.string().nullable(), commit: z.string().nullable(), worktree: z.string().nullable(), added: z.number(), removed: z.number() }).nullable(),
    },
    memory: { scope: 'all', schema: z.object({ used: z.number(), total: z.number() }) },
    totals: {
      scope: 'session',
      schema: z
        .object({
          input: z.number(),
          output: z.number(),
          cached: z.number(),
          total: z.number(),
          cost: z.number(),
          noPrice: z.array(z.string()),
          workMs: z.number(),
          running: z.boolean(),
          at: z.number(),
          words: z.object({ you: z.object({ words: z.number(), chars: z.number() }), claude: z.object({ words: z.number(), chars: z.number() }) }),
        })
        .nullable(),
    },
    context: {
      scope: 'session',
      schema: z
        .object({
          model: z.string().nullable(),
          modelName: z.string().nullable(),
          effort: z.string().nullable(),
          fast: z.boolean(),
          length: z.number().nullable(),
          window: z.number(),
          point: z.number().nullable(),
          percent: z.number().nullable(),
          usable: z.number().nullable(),
        })
        .nullable(),
    },
    limits: {
      scope: 'all',
      schema: z.array(
        z.object({
          limit: z.string(),
          name: z.string(),
          percent: z.number(),
          resetsAt: z.number().nullable(),
          asOf: z.number(),
          source: z.enum(['usage-run', 'rate-limit-event', 'app-history']),
          forecast: z.object({ percentAtReset: z.number(), reachesAt: z.number().nullable() }).nullable(),
          applies: z.boolean().optional(),
        }),
      ),
    },
    usageRun: { scope: 'all', schema: z.object({ failedAt: z.number().nullable() }) },
  },
  settings: {
    usageOff: z.array(UsageView).optional(),
    memoryPcs: z.array(z.string()).optional(),
  },
});

export type LimitReading = z.output<typeof shared.data.limits.schema>[number];
