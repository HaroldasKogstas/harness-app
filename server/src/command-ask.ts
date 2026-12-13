import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { query, type SDKUserMessage, type SpawnedProcess, type SpawnOptions } from '@anthropic-ai/claude-agent-sdk/core';
import { usageRunPrefix } from '@harness/protocol/pipe';
import { commandFolder, type SlashCommand } from '@harness/protocol/slash';
import type { CommandList } from './commands.ts';
import { engineSources } from './session.ts';

export type CommandAskOptions = {
  enginePath: string;
  claudeFolder: string;
  plugin(): string | undefined;
  spawn(options: SpawnOptions, runId: string): SpawnedProcess;
  limitMs?: number;
};

export async function askEngineCommands(options: CommandAskOptions, cwd: string): Promise<SlashCommand[] | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.limitMs ?? 60_000);
  const sessionId = randomUUID();
  let end = (): void => {};
  const held = new Promise<void>((resolve) => (end = resolve));
  async function* input(): AsyncGenerator<SDKUserMessage> {
    await held;
  }
  const run = query({
    prompt: input(),
    options: {
      pathToClaudeCodeExecutable: options.enginePath,
      spawnClaudeCodeProcess: (spawnOptions) => options.spawn(spawnOptions, `${usageRunPrefix}commands-${sessionId}`),
      cwd,
      sessionId,
      persistSession: false,
      strictMcpConfig: true,
      abortController: controller,
      ...engineSources(options.plugin()),
    },
  });
  const reading = (async () => {
    for await (const message of run) void message;
  })().catch(() => {});
  try {
    return await run.supportedCommands();
  } catch {
    return null;
  } finally {
    end();
    void reading.then(() => {
      clearTimeout(timer);
      fs.rmdir(path.join(options.claudeFolder, 'session-env', sessionId), () => {});
    });
  }
}

export function createCommandAsk(list: CommandList, ask: (folder: string) => Promise<SlashCommand[] | null>, folder: () => string): { run(at?: string): void; want(at: string): void } {
  const running = new Set<string>();
  const run = (at = folder()): void => {
    const key = commandFolder(at);
    if (running.has(key)) return;
    running.add(key);
    let newer = false;
    const stop = list.subscribe((_commands, changed) => {
      if (changed === key) newer = true;
    });
    void ask(at).then((commands) => {
      stop();
      running.delete(key);
      if (!newer && commands !== null && commands.length > 0) list.set(at, commands);
    });
  };
  return {
    run,
    want(at) {
      if (!list.has(at)) run(at);
    },
  };
}
