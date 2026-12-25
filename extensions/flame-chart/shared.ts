import { defineShared, z } from '@harness/extension-api';

export const laneIds = ['wait', 'model', 'files', 'shell', 'web', 'other', 'you', 'agents'] as const;

const Lane = z.enum(laneIds);

const Row = z.object({
  id: z.string(),
  lane: Lane,
  title: z.string(),
  depth: z.number().int(),
});

const Bar = z.object({
  lane: Lane,
  id: z.string(),
  row: z.string(),
  tool: z.string(),
  label: z.string(),
  startedAt: z.number(),
  endedAt: z.number().optional(),
  status: z.enum(['run', 'ok', 'err']),
  span: z.boolean().optional(),
  jump: z.string().optional(),
});

const Turn = z.object({
  index: z.number().int(),
  startedAt: z.number(),
  endedAt: z.number().optional(),
  lastAt: z.number(),
  running: z.boolean(),
  rows: z.array(Row),
  bars: z.array(Bar),
});

const Flame = z.object({ count: z.number().int(), turn: Turn.nullable() });

export type LaneId = z.infer<typeof Lane>;
export type Row = z.infer<typeof Row>;
export type Bar = z.infer<typeof Bar>;
export type Turn = z.infer<typeof Turn>;
export type Flame = z.infer<typeof Flame>;

export const turnKey = (sessionId: string, index: number | null): string => (index === null ? sessionId : `${sessionId}#${index}`);

export function parseKey(key: string): { sessionId: string; index: number | null } {
  const at = key.lastIndexOf('#');
  const index = at < 0 ? Number.NaN : Number(key.slice(at + 1));
  return Number.isInteger(index) && index > 0 ? { sessionId: key.slice(0, at), index } : { sessionId: key, index: null };
}

export const shared = defineShared({
  about: { title: 'Timeline', adds: 'The Timeline in the rail.' },
  data: {
    turn: { scope: 'key', schema: Flame.nullable() },
  },
});
