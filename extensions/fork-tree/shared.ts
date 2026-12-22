import { DateRangeSchema, defineShared, z } from '@harness/extension-api';

export const Missing = z.enum(['deleted', 'not-here']).nullable();

export const Link = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('fork'), source: z.string(), point: z.string().nullable(), missing: Missing }),
  z.object({ kind: z.literal('child'), parent: z.string(), missing: Missing }),
]);

export const Row = z.object({
  sessionId: z.string(),
  name: z.string().nullable(),
  project: z.object({ path: z.string(), name: z.string() }).nullable(),
  lastActivity: z.number().nullable(),
  link: Link.nullable(),
});

export type Row = z.infer<typeof Row>;

export const Filters = z.object({ all: z.boolean(), offProjects: z.array(z.string()), noProjects: z.boolean(), date: DateRangeSchema, device: z.string().max(100).optional() });

export type Filters = z.infer<typeof Filters>;

export const shared = defineShared({
  about: { title: 'Fork tree', adds: 'The Fork tree page.' },
  data: { rows: { scope: 'all', schema: z.array(Row) }, last: { scope: 'all', schema: Filters.nullable() } },
  actions: { remember: { input: Filters, output: z.object({}) } },
});
