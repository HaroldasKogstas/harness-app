import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { query, type SpawnedProcess, type SpawnOptions } from '@anthropic-ai/claude-agent-sdk';
import type { effortLevels } from '@harness/protocol/launch';
import { usageRunPrefix } from '@harness/protocol/pipe';
import { sideRunPrompt } from '@harness/protocol/side-chat';
import type { SideAnswer, SidePair } from './side-chat.ts';
import type { CompactWindow } from '@harness/protocol/compact';
import { compactFlag } from './compact-windows.ts';

export type SideRunOptions = { enginePath: string; claudeFolder: string; spawn(options: SpawnOptions, runId: string): SpawnedProcess };

export type SideRunRequest = { sessionId: string; cwd: string; model: string | null; effort: (typeof effortLevels)[number] | null; question: string; history: readonly SidePair[]; signal: AbortSignal; compactWindow?: CompactWindow };

export function createSideRun(options: SideRunOptions): (request: SideRunRequest) => Promise<SideAnswer> {
  return async (request) => {
    const controller = new AbortController();
    const stop = (): void => controller.abort();
    request.signal.addEventListener('abort', stop, { once: true });
    const forkId = randomUUID();
    try {
      const run = query({
        prompt: sideRunPrompt(request.question, request.history),
        options: {
          pathToClaudeCodeExecutable: options.enginePath,
          spawnClaudeCodeProcess: (spawnOptions) => options.spawn(spawnOptions, `${usageRunPrefix}side-${forkId}`),
          cwd: request.cwd,
          resume: request.sessionId,
          forkSession: true,
          sessionId: forkId,
          persistSession: false,
          abortController: controller,
          settingSources: [],
          mcpServers: {},
          strictMcpConfig: true,
          tools: [],
          maxTurns: 1,
          ...(request.model === null ? {} : { model: request.model }),
          ...(request.effort === null ? {} : { effort: request.effort }),
          ...(request.compactWindow === undefined ? {} : { settings: compactFlag(request.compactWindow), settingsDelivery: 'argv' as const }),
        },
      });
      let model: string | undefined;
      for await (const message of run) {
        if (message.type === 'system' && message.subtype === 'init') model = message.model;
        if (message.type !== 'result') continue;
        if (message.subtype === 'success' && !message.is_error) return { response: message.result.trim(), synthetic: false, ...(model === undefined ? {} : { model }) };
        throw new Error((message.subtype === 'success' ? message.result : message.errors.join('\n')) || 'No answer came.');
      }
      return null;
    } finally {
      request.signal.removeEventListener('abort', stop);
      fs.rm(path.join(options.claudeFolder, 'session-env', forkId), { recursive: true, force: true }, () => {});
    }
  };
}
