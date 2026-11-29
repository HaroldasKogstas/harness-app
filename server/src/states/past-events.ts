import { Worker } from 'node:worker_threads';
import type { LiveEvent } from '@harness/extension-api';

export type PastJob = { projects: string; since: number; sentPrompts: string[] };

export function readPastEvents(projects: string, since: number, sentPrompts: readonly string[] = []): Promise<LiveEvent[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./past-events-worker.ts', import.meta.url), { workerData: { projects, since, sentPrompts: [...sentPrompts] } satisfies PastJob });
    let events: LiveEvent[] = [];
    worker.once('message', (message: LiveEvent[]) => {
      events = message;
    });
    worker.once('error', reject);
    worker.once('exit', (code) => (code === 0 ? resolve(events) : reject(new Error(`The past events worker ended with code ${code}.`))));
  });
}
