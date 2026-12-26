import { ColorSchema as Color, defineShared, z } from '@harness/extension-api';

const Series = z.object({
  step: z.number(),
  end: z.number(),
  rates: z.array(z.number()),
  marks: z.array(z.object({ at: z.number(), tokens: z.number() })),
  spans: z.array(z.object({ from: z.number(), to: z.number().nullable(), label: z.string() })),
  busy: z.number(),
});

const Overlap = z.enum(['both', 'session', 'all']);
const Legend = z.enum(['line', 'wrap', 'lines']);

export const shared = defineShared({
  about: { title: 'Pulse', adds: 'Pulse in the rail, and the Pulse lines in the status line.' },
  data: {
    pulse: { scope: 'session', schema: Series.nullable(), live: true },
    all: { scope: 'all', schema: Series, live: true },
  },
  settings: {
    lines: z.enum(['both', 'session', 'all']).optional(),
    overlap: Overlap.optional(),
    legend: Legend.optional(),
    sessionColor: Color.optional(),
    allColor: Color.optional(),
    sessionScale: z.boolean().optional(),
    allScale: z.boolean().optional(),
    pcs: z.array(z.string()).optional(),
    allPcs: z.array(z.string()).optional(),
  },
});

export type PulseView = z.output<typeof Series>;
export type Overlap = z.output<typeof Overlap>;
export type Legend = z.output<typeof Legend>;
