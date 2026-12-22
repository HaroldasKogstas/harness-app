import { defineShared, z } from '@harness/extension-api';

const Status = z.enum(['run', 'ok', 'err']);

const Call = z.object({
  id: z.string(),
  tool: z.string(),
  label: z.string(),
  at: z.number(),
  took: z.number().nullable(),
  status: Status,
});

export const agentStates = ['running', 'needs-you', 'unread', 'idle', 'done', 'error'] as const;

const AgentState = z.enum(agentStates);

const Agent = z.object({
  id: z.string(),
  parent: z.string().nullable(),
  name: z.string(),
  type: z.string().nullable(),
  model: z.string().nullable(),
  effort: z.string().nullable(),
  state: AgentState,
  detail: z.string().nullable(),
  now: Call.nullable(),
  tokens: z.number().nullable(),
  uses: z.number(),
  calls: z.array(Call),
  startedAt: z.number(),
});

const Tick = z.object({ at: z.number(), took: z.number().nullable(), agent: z.string(), status: Status });

const FlowSession = z.object({
  sessionId: z.string(),
  name: z.string(),
  project: z.string().nullable(),
  state: AgentState,
  agents: z.array(Agent),
  ticks: z.array(Tick),
  refused: z.object({ calls: z.number(), limit: z.number().nullable() }).optional(),
});

const Blip = z.object({
  sessionId: z.string(),
  name: z.string(),
  state: z.enum(['running', 'needs-you', 'unread', 'idle']),
  since: z.number(),
});

export type Call = z.infer<typeof Call>;
export type AgentState = z.infer<typeof AgentState>;
export type Agent = z.infer<typeof Agent>;
export type Tick = z.infer<typeof Tick>;
export type FlowSession = z.infer<typeof FlowSession>;
export type Blip = z.infer<typeof Blip>;

export const tickSpan = 10 * 60_000;

const families = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/;
const oldFamilies = /^claude-(\d+)(?:-(\d{1,2}))?-([a-z]+)(?:-\d{8})?$/;
const capital = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

export function modelName(model: string | null): string | null {
  if (model === null) return null;
  const id = model.replace(/\[[^\]]*\]$/, '');
  const match = families.exec(id);
  if (match !== null) return `${capital(match[1] ?? '')} ${match[2]}${match[3] === undefined ? '' : `.${match[3]}`}`;
  const old = oldFamilies.exec(id);
  if (old !== null) return `${capital(old[3] ?? '')} ${old[1]}${old[2] === undefined ? '' : `.${old[2]}`}`;
  return /^[a-z]+$/.test(id) ? capital(id) : id;
}

export const PageState = z.object({ view: z.enum(['flow', 'radar']).default('flow') });

export const shared = defineShared({
  about: { title: 'Agents', adds: 'The Agents page, and Flow and Radar in the rail.' },
  data: {
    flow: { scope: 'all', schema: z.object({ sessions: z.array(FlowSession), at: z.number() }) },
    session: { scope: 'key', schema: FlowSession.nullable() },
    radar: { scope: 'all', schema: z.object({ blips: z.array(Blip), at: z.number() }) },
    look: { scope: 'key', schema: z.object({ model: z.string().nullable(), effort: z.string().nullable() }).nullable() },
  },
  settings: {
    flowPart: z.enum(['session', 'all']).optional(),
  },
});
