import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import type { LiveEvent } from '@harness/extension-api';
import { createReading, readBuffer } from '../transcript/lines.ts';
import { wholeLines } from '../transcript/watcher.ts';
import { createLineEvents } from './line-events.ts';
import type { PastJob } from './past-events.ts';
import { entries } from '../transcript/chunks.ts';

const job = workerData as PastJob;
const sent = new Set(job.sentPrompts);

async function eventsOf(file: string): Promise<LiveEvent[]> {
  const events = createLineEvents(path.basename(file, '.jsonl'));
  const found: LiveEvent[] = [];
  const handle = await fsp.open(file, 'r');
  try {
    const { size } = await handle.stat();
    const read = createReading();
    let to = 0;
    while (to < size) {
      const buffer = await wholeLines(handle, to, size);
      if (buffer.length === 0) break;
      readBuffer(buffer, read, sent);
      for (const line of read.lines.splice(0)) for (const event of events.step(line)) if (event.at >= job.since) found.push(event);
      to += buffer.length;
    }
  } finally {
    await handle.close();
  }
  return found;
}

const files = entries(job.projects)
  .filter((project) => project.isDirectory())
  .flatMap((project) => entries(path.join(job.projects, project.name)).filter((entry) => entry.isFile() && entry.name.endsWith('.jsonl')).map((entry) => path.join(job.projects, project.name, entry.name)))
  .filter((file) => (fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0) >= job.since);

const events: LiveEvent[] = [];
for (const file of files) {
  try {
    events.push(...(await eventsOf(file)));
  } catch {
    continue;
  }
}
parentPort?.postMessage(events.sort((a, b) => a.at - b.at));
