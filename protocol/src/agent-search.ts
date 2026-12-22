import { z } from 'zod';

export const confidences = ['high', 'medium', 'low'] as const;

export const AgentSearchHit = z.object({
  sessionId: z.string(),
  uuid: z.string().nullable(),
  name: z.string().nullable(),
  project: z.object({ name: z.string(), path: z.string() }).nullable(),
  time: z.number().nullable(),
  role: z.enum(['user', 'assistant']).nullable(),
  quote: z.string().nullable(),
  reason: z.string(),
  confidence: z.enum(confidences),
  device: z.string().optional(),
});

export type AgentSearchHit = z.infer<typeof AgentSearchHit>;

export const AgentSearchRun = z.object({
  state: z.enum(['idle', 'running', 'done', 'failed', 'stopped']),
  prompt: z.string(),
  queries: z.array(z.string()),
  results: z.array(AgentSearchHit),
  error: z.string().nullable(),
  startedAt: z.number().nullable(),
});

export type AgentSearchRun = z.infer<typeof AgentSearchRun>;

export const idleAgentSearch: AgentSearchRun = { state: 'idle', prompt: '', queries: [], results: [], error: null, startedAt: null };

export type AgentSearch = {
  find(request: { prompt: string }, onQuery: (query: string) => void): { done: Promise<{ results: AgentSearchHit[] } | { error: string }>; cancel(): void };
};
