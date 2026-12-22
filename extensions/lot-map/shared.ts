import { defineShared, z } from '@harness/extension-api';

export const stationIds = ['you', 'model', 'memory', 'files', 'shell', 'web', 'browser', 'agents', 'skills', 'hooks'] as const;

const Station = z.enum(stationIds);

const Entry = z.object({
  id: z.string(),
  station: Station,
  label: z.string(),
  from: z.enum(['core', 'agents', 'inbound']),
  startedAt: z.number(),
  endedAt: z.number().optional(),
  status: z.enum(['run', 'ok', 'err', 'block']),
  agentId: z.string().optional(),
  mark: z.enum(['switch', 'done']).optional(),
});

const Board = z.object({
  entries: z.array(Entry),
  counts: z.partialRecord(Station, z.number()),
  faults: z.partialRecord(Station, z.number()),
  agents: z.array(z.string()),
  model: z.string().optional(),
  modelName: z.string().optional(),
  effort: z.string().optional(),
  context: z.number().optional(),
  switchedAt: z.number().optional(),
});

export type StationId = z.infer<typeof Station>;
export type Entry = z.infer<typeof Entry>;
export type Board = z.infer<typeof Board>;

export function shortModel(model: string): string {
  const match = /claude-([a-z]+)-(\d+)(?:-(\d{1,2})(?!\d))?/.exec(model);
  return match === null ? model : `${(match[1] ?? '').charAt(0).toUpperCase()}${(match[1] ?? '').slice(1)} ${match[2]}${match[3] === undefined ? '' : `.${match[3]}`}`;
}

export const shared = defineShared({
  about: { title: 'Map', adds: 'The Map in the rail.' },
  data: {
    board: { scope: 'session', schema: Board.nullable() },
  },
});
