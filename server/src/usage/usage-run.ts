import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { query, type SpawnedProcess, type SpawnOptions } from '@anthropic-ai/claude-agent-sdk';
import { usageRunPrefix } from '@harness/protocol/pipe';
import { readingsOfUsageReport, readingsOfUsageText, type Reading } from './limits.ts';

export type UsageRunOptions = {
  enginePath: string;
  folder: string;
  spawn(options: SpawnOptions, runId: string): SpawnedProcess;
  signal?: AbortSignal;
};

function abortOn(signal: AbortSignal): AbortController {
  const controller = new AbortController();
  if (signal.aborted) controller.abort();
  else signal.addEventListener('abort', () => controller.abort(), { once: true });
  return controller;
}

export type UsageRun = { readings: Reading[] | null; subtype: string | null; isError: boolean | null; result: string | null };

export async function runUsage(options: UsageRunOptions): Promise<UsageRun> {
  fs.mkdirSync(options.folder, { recursive: true });
  const runId = `${usageRunPrefix}${randomUUID()}`;
  const run = query({
    prompt: '/usage',
    options: {
      pathToClaudeCodeExecutable: options.enginePath,
      spawnClaudeCodeProcess: (spawnOptions) => options.spawn(spawnOptions, runId),
      cwd: options.folder,
      ...(options.signal === undefined ? {} : { abortController: abortOn(options.signal) }),
      persistSession: false,
      settingSources: [],
      mcpServers: {},
      strictMcpConfig: true,
    },
  });
  let report: unknown = null;
  const ended: Omit<UsageRun, 'readings'> = { subtype: null, isError: null, result: null };
  for await (const message of run) {
    const carried = (message as { usage_report?: unknown }).usage_report;
    if (carried !== undefined) report = carried;
    if (message.type !== 'result') continue;
    Object.assign(ended, { subtype: message.subtype, isError: message.is_error, result: message.subtype === 'success' ? message.result : message.errors.join('\n') });
    break;
  }
  const now = Date.now();
  return { readings: readingsOfUsageReport(report, now) ?? (ended.isError === false ? readingsOfUsageText(ended.result, now) : null), ...ended };
}
