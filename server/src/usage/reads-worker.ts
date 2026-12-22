import { DatabaseSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';
import { createUsageReads } from './reads.ts';
import type { FromReadsWorker, ToReadsWorker } from './usage-reader.ts';

const { file } = workerData as { file: string };
const db = new DatabaseSync(file, { readOnly: true });
let version = 0;
const reads = createUsageReads(db, () => version);

parentPort?.on('message', ({ id, name, args, version: asked }: ToReadsWorker) => {
  version = asked;
  let answer: FromReadsWorker;
  try {
    answer = { id, value: (reads[name] as (...values: unknown[]) => unknown)(...args) };
  } catch (error) {
    answer = { id, error: String(error) };
  }
  parentPort?.postMessage(answer);
});
