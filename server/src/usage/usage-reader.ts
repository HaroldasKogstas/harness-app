import { Worker } from 'node:worker_threads';
import type { Log } from '@harness/protocol/log';
import type { SumsQuery, UsageRanks, UsageStats, UsageSums, WordSums, WordsQuery } from '@harness/protocol/usage';
import type { UsageReads } from './reads.ts';

export type ToReadsWorker = { id: number; name: keyof UsageReads; args: unknown[]; version: number };
export type FromReadsWorker = { id: number; value?: unknown; error?: string };

export type UsageReader = {
  sums(query: SumsQuery): Promise<UsageSums>;
  wordSums(query: WordsQuery): Promise<WordSums>;
  stats(range: { from: number; to: number }): Promise<UsageStats>;
  heatmap(): Promise<UsageStats['heatmap']>;
  ranks(): Promise<UsageRanks>;
  close(): Promise<void>;
};

const idleMs = 10 * 60 * 1000;

export function openUsageReader(options: { file: string; version(): number; log?: Log }): UsageReader {
  const waiting = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  let worker: Worker | undefined;
  let idle: NodeJS.Timeout | undefined;
  let next = 0;

  function start(): Worker {
    const started = new Worker(new URL('./reads-worker.ts', import.meta.url), { workerData: { file: options.file } });
    started.unref();
    let failure = 'The thread that reads the usage record stopped.';
    started.on('message', ({ id, value, error }: FromReadsWorker) => {
      const ask = waiting.get(id);
      waiting.delete(id);
      if (error === undefined) ask?.resolve(value);
      else ask?.reject(new Error(error));
    });
    started.once('error', (error) => {
      failure = String(error);
      options.log?.('usage-reads-failed', { error: failure });
    });
    started.once('exit', () => {
      if (worker !== started) return;
      worker = undefined;
      for (const ask of waiting.values()) ask.reject(new Error(failure));
      waiting.clear();
    });
    return started;
  }

  function stop(): Promise<number> | undefined {
    clearTimeout(idle);
    const running = worker;
    return running?.terminate();
  }

  function rest(): void {
    clearTimeout(idle);
    idle = setTimeout(() => (waiting.size === 0 ? void stop() : rest()), idleMs);
    idle.unref();
  }

  function ask<T>(name: keyof UsageReads, ...args: unknown[]): Promise<T> {
    rest();
    worker ??= start();
    const id = ++next;
    const answer = new Promise<T>((resolve, reject) => waiting.set(id, { resolve: resolve as (value: unknown) => void, reject }));
    worker.postMessage({ id, name, args, version: options.version() } satisfies ToReadsWorker);
    return answer;
  }

  return {
    sums: (query) => ask('sums', query),
    wordSums: (query) => ask('wordSums', query),
    stats: (range) => ask('stats', range, Date.now()),
    heatmap: () => ask('heatmap', Date.now()),
    ranks: () => ask('ranks'),
    async close() {
      await stop();
    },
  };
}
