import { ColorSchema, defineShared, SystemHistorySchema, SystemStateSchema, z } from '@harness/extension-api';

export const ranges = [
  { seconds: 10, title: '10 s' },
  { seconds: 30, title: '30 s' },
  { seconds: 60, title: '1 min' },
  { seconds: 300, title: '5 min' },
  { seconds: 900, title: '15 min' },
  { seconds: 1800, title: '30 min' },
  { seconds: 3600, title: '60 min' },
] as const;

export const defaultRange = 60;

export const parts = ['cpu', 'memory', 'gpu', 'network', 'disk'] as const;

export type Part = (typeof parts)[number];

const View = z.object({ graph: z.boolean().optional(), range: z.number().int().positive().optional(), device: z.string().optional(), cores: z.enum(['bars', 'graphs', 'off']).optional(), scale: z.boolean().optional(), pcs: z.array(z.string()).optional() });

export type View = z.output<typeof View>;

export const shared = defineShared({
  about: { title: 'System monitor', adds: 'CPU, RAM, GPU, network, and disk in the rail and in the status line.' },
  data: {
    state: { scope: 'key', schema: SystemStateSchema, live: true },
  },
  actions: {
    history: { input: z.object({ keys: z.array(z.string()).max(200), range: z.number().positive().max(3600_000), points: z.number().int().positive().max(2000) }), output: SystemHistorySchema },
  },
  settings: {
    bottom: z.record(z.string(), View).optional(),
    rail: z.record(z.string(), View).optional(),
    folded: z.array(z.string()).optional(),
    cpuColor: ColorSchema.optional(),
    memoryColor: ColorSchema.optional(),
    gpuColor: ColorSchema.optional(),
    networkColor: ColorSchema.optional(),
    diskColor: ColorSchema.optional(),
  },
});
