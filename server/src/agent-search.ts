import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { createSdkMcpServer, query, tool, type Options, type SpawnedProcess, type SpawnOptions } from '@anthropic-ai/claude-agent-sdk/core';
import { z } from 'zod';
import { confidences, type AgentSearch, type AgentSearchHit } from '@harness/protocol/agent-search';
import type { effortLevels } from '@harness/protocol/launch';
import { usageRunPrefix } from '@harness/protocol/pipe';
import type { ListedSession } from '@harness/protocol/sessions';
import type { AgentAnswer } from './agent-desk.ts';
import type { RemoteHit } from './agent-reach.ts';
import { findTool, scan, type FindInput } from './agent-tools.ts';

export const agentSearchServer = 'harness';

export const agentSearchTools = ['find_sessions', 'report_results'].map((name) => `mcp__${agentSearchServer}__${name}`);

export const agentSearchCaller = 'ask-an-agent';

export const mostResults = 5;

const ReportResult = z.object({
  sessionId: z.string().min(1).describe('The Session ID.'),
  uuid: z.string().optional().describe('The uuid of the message that the user means.'),
  reason: z.string().describe('One short sentence to the user, such as "You asked about the failed build here on Nov 16".'),
  confidence: z.enum(confidences).describe('high, medium, or low.'),
});

const Report = z.object({ results: z.array(ReportResult).max(mostResults) });

export type ReportResult = z.infer<typeof ReportResult>;

const record = (value: unknown): Record<string, unknown> => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

function toolUses(message: unknown): Array<{ name: string; input: Record<string, unknown> }> {
  const row = record(message);
  if (row.type !== 'assistant') return [];
  const content = record(row.message).content;
  if (!Array.isArray(content)) return [];
  return content.flatMap((block) => {
    const part = record(block);
    return part.type === 'tool_use' && typeof part.name === 'string' ? [{ name: part.name, input: record(part.input) }] : [];
  });
}

export function reportOf(message: unknown): ReportResult[] | null {
  let found: ReportResult[] | null = null;
  for (const use of toolUses(message)) {
    if (use.name !== agentSearchTools[1]) continue;
    const parsed = Report.safeParse(use.input);
    if (parsed.success) found = parsed.data.results;
  }
  return found;
}

export function queriesOf(message: unknown): string[] {
  return toolUses(message).flatMap((use) => {
    if (use.name !== agentSearchTools[0]) return [];
    const words = typeof use.input.query === 'string' ? use.input.query.trim() : '';
    const inside = typeof use.input.sessionId === 'string' && use.input.sessionId !== '' ? `in ${use.input.sessionId.slice(0, 8)}` : '';
    const text = [words, inside].filter((part) => part !== '').join(' ');
    return [text === '' ? 'read a Session' : text];
  });
}

const quoteWidth = 240;

export async function hitsOf(results: readonly ReportResult[], deps: { sessions: { get(sessionId: string): ListedSession | undefined }; sentPrompts?(sessionId: string): ReadonlySet<string>; elsewhere?(sessionId: string, uuid: string | undefined): RemoteHit | null }): Promise<AgentSearchHit[]> {
  const hits: AgentSearchHit[] = [];
  const seen = new Set<string>();
  for (const result of results) {
    const key = `${result.sessionId} ${result.uuid ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const remote = deps.sessions.get(result.sessionId) === undefined ? (deps.elsewhere?.(result.sessionId, result.uuid) ?? null) : null;
    const session = deps.sessions.get(result.sessionId) ?? remote?.session;
    if (session === undefined) continue;
    let message: { role: 'user' | 'assistant'; time: string; text: string } | null = remote?.message ?? null;
    if ('file' in session && remote === null && session.file !== undefined && result.uuid !== undefined && result.uuid !== '') {
      await scan(session.file, deps.sentPrompts?.(session.sessionId) ?? new Set(), (line) => {
        if (line.uuid === result.uuid) message = line;
      });
    }
    const found = message as { role: 'user' | 'assistant'; time: string; text: string } | null;
    const text = found?.text.replace(/\s+/g, ' ').trim() ?? null;
    hits.push({
      sessionId: session.sessionId,
      uuid: result.uuid === undefined || result.uuid === '' ? null : result.uuid,
      name: session.name,
      project: session.project === null ? null : { name: session.project.name, path: session.project.path },
      time: found === null ? null : Date.parse(found.time) || null,
      role: found?.role ?? null,
      quote: text === null ? null : text.length > quoteWidth ? `${text.slice(0, quoteWidth - 1)}…` : text,
      reason: result.reason.trim(),
      confidence: result.confidence,
      ...(remote === null ? {} : { device: remote.device }),
    });
  }
  return hits;
}

const day = (at: Date): string => at.toISOString().slice(0, 10);

export function agentSearchPrompt(today: Date): string {
  return [
    `You find a place in the past Sessions (conversations) of the user with Claude. The user describes a message: what was said, about when, and in which Project. Today is ${day(today)}.`,
    '',
    'Your tools: find_sessions searches the Sessions on each PC of the user through the search index of the Harness, and only reads. report_results gives your answer.',
    '',
    '1. Search with several queries: the words of the user, synonyms, words that the message likely holds, and short phrases. All words of a query must be in one message, so use few words in each query. Set role to user for the messages of the user only, or to assistant for the replies only. Set project when the user names a Project.',
    '2. Read around each good hit: call find_sessions with its sessionId (with a query, or with no query to read the Session in order) to make sure that it is the place.',
    `3. Call report_results one time, with 1 to ${mostResults} results, best first. Each result has the Session ID, the uuid of the message that the user means (the message of the user for "where did I ask", the reply for "where did Claude answer"), a reason of one short sentence to the user, such as "You asked about the failed build here on Nov 16", and a confidence: high, medium, or low. Give more than one result only when you are not sure, or when more than one place fits. When nothing fits, call report_results with no results.`,
    '',
    'Do not answer with text. Your answer is the call of report_results.',
  ].join('\n');
}

export type AgentSearchOptions = {
  enginePath: string;
  folder: string;
  spawn(options: SpawnOptions, runId: string): SpawnedProcess;
  find(input: FindInput & { device?: string }): Promise<string | AgentAnswer>;
  sessions: { get(sessionId: string): ListedSession | undefined };
  elsewhere?(sessionId: string, uuid: string | undefined): RemoteHit | null;
  sentPrompts?(sessionId: string): ReadonlySet<string>;
  pick(): { model: string; effort: (typeof effortLevels)[number] };
  limitMs?: number;
  now?(): Date;
};

export function agentSearchToolsOf(find: AgentSearchOptions['find']) {
  return [findTool(find), tool('report_results', `Give the places that you found: 0 to ${mostResults} results, best first. Call it one time, at the end.`, Report.shape, async () => ({ content: [{ type: 'text' as const, text: 'Recorded. End your turn now.' }] }))];
}

export function agentSearchOptions(options: AgentSearchOptions, runId: string, controller: AbortController): Options {
  const pick = options.pick();
  return {
    pathToClaudeCodeExecutable: options.enginePath,
    spawnClaudeCodeProcess: (spawnOptions) => options.spawn(spawnOptions, runId),
    cwd: options.folder,
    abortController: controller,
    persistSession: false,
    settingSources: [],
    mcpServers: { [agentSearchServer]: createSdkMcpServer({ name: agentSearchServer, version: '1.0.0', tools: agentSearchToolsOf(options.find) }) },
    strictMcpConfig: true,
    tools: [],
    allowedTools: agentSearchTools,
    permissionMode: 'dontAsk',
    maxTurns: 30,
    systemPrompt: agentSearchPrompt(options.now?.() ?? new Date()),
    model: pick.model,
    effort: pick.effort,
  };
}

export function createAgentSearch(options?: AgentSearchOptions): AgentSearch {
  return {
    find: (request, onQuery) => {
      if (options === undefined) return { done: Promise.resolve({ error: 'Claude is not available in this engine server.' }), cancel: () => {} };
      const controller = new AbortController();
      let reason: string | null = null;
      const stop = (why: string): void => {
        if (reason !== null) return;
        reason = why;
        controller.abort();
      };
      const timer = setTimeout(() => stop('The agent took too long, and the run stopped.'), options.limitMs ?? 300_000);
      const done = (async (): Promise<{ results: AgentSearchHit[] } | { error: string }> => {
        try {
          fs.mkdirSync(options.folder, { recursive: true });
          const runId = `${usageRunPrefix}find-${randomUUID()}`;
          const run = query({ prompt: request.prompt, options: agentSearchOptions(options, runId, controller) });
          for await (const message of run) {
            if (reason !== null) break;
            for (const text of queriesOf(message)) onQuery(text);
            const report = reportOf(message);
            if (report !== null) {
              const results = await hitsOf(report, options);
              stop('Done.');
              return { results };
            }
            if (message.type !== 'result') continue;
            if (message.subtype === 'success' && !message.is_error) return { error: 'The agent ended with no results.' };
            return { error: message.subtype === 'success' ? message.result : message.errors.join('\n') || 'The agent gave no answer.' };
          }
          return { error: reason ?? 'The agent gave no answer.' };
        } catch (error) {
          return { error: reason ?? (error instanceof Error ? error.message : String(error)) };
        } finally {
          clearTimeout(timer);
        }
      })();
      return { done, cancel: () => stop('Stopped.') };
    },
  };
}
