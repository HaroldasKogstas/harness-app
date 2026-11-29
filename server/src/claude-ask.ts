import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { query, type SpawnedProcess, type SpawnOptions } from '@anthropic-ai/claude-agent-sdk';
import type { ClaudeAsk, ClaudeAskRequest } from '@harness/extension-api';
import { usageRunPrefix } from '@harness/protocol/pipe';

export type ClaudeAskOptions = {
  enginePath: string;
  folder: string;
  spawn(options: SpawnOptions, runId: string): SpawnedProcess;
  limitMs?: number;
};

const systemPrompt = 'You write short plain texts about changes in a git repository. Answer with the text only: no greeting, no preface, and no code fence around the whole answer.';

export type ServerAskRequest = ClaudeAskRequest & { model?: string; system?: string };

export function createClaudeAsk(options?: ClaudeAskOptions): { ask(request: ServerAskRequest): ReturnType<ClaudeAsk['ask']> } {
  return {
    ask: (request: ServerAskRequest) => {
      if (options === undefined) return { done: Promise.resolve({ error: 'Claude is not available in this engine server.' }), cancel: () => {} };
      const controller = new AbortController();
      let reason: string | null = null;
      const stop = (why: string): void => {
        if (reason !== null) return;
        reason = why;
        controller.abort();
      };
      const timer = setTimeout(() => stop('Claude took too long, and the run stopped.'), options.limitMs ?? 180_000);
      const done = (async (): Promise<{ text: string } | { error: string }> => {
        try {
          fs.mkdirSync(options.folder, { recursive: true });
          const runId = `${usageRunPrefix}ask-${randomUUID()}`;
          const run = query({
            prompt: request.input === '' ? request.prompt : `${request.prompt}\n\n${request.input}`,
            options: {
              pathToClaudeCodeExecutable: options.enginePath,
              spawnClaudeCodeProcess: (spawnOptions) => options.spawn(spawnOptions, runId),
              cwd: options.folder,
              abortController: controller,
              persistSession: false,
              settingSources: [],
              mcpServers: {},
              strictMcpConfig: true,
              tools: [],
              maxTurns: 1,
              systemPrompt: request.system ?? systemPrompt,
              ...(request.model === undefined ? {} : { model: request.model }),
            },
          });
          for await (const message of run) {
            if (reason !== null) break;
            if (message.type !== 'result') continue;
            if (message.subtype === 'success' && !message.is_error) return { text: message.result.trim() };
            return { error: message.subtype === 'success' ? message.result : message.errors.join('\n') || 'Claude gave no answer.' };
          }
          return { error: reason ?? 'Claude gave no answer.' };
        } catch (error) {
          return { error: reason ?? (error instanceof Error ? error.message : String(error)) };
        } finally {
          clearTimeout(timer);
        }
      })();
      return { done, cancel: () => stop('Canceled.') };
    },
  };
}
