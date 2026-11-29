import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { createReading, readBuffer } from '../transcript/lines.ts';
import { wholeLines } from '../transcript/watcher.ts';
import { createTree, emptyFacts, fold } from './facts.ts';
import type { FromWorker, WorkerJob } from './session-list.ts';
import { entries } from '../transcript/chunks.ts';

const job = workerData as WorkerJob;
const post = (message: FromWorker): void => parentPort?.postMessage(message);

function transcripts(projects: string): string[] {
  return entries(projects)
    .filter((project) => project.isDirectory())
    .flatMap((project) =>
      entries(path.join(projects, project.name))
        .filter((entry) => entry.isFile() && entry.name.endsWith('.jsonl'))
        .map((entry) => {
          const file = path.join(projects, project.name, entry.name);
          return { file, mtime: fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0 };
        }),
    )
    .sort((a, b) => b.mtime - a.mtime)
    .map((item) => item.file);
}

async function readTranscript(file: string, sentPrompts: ReadonlySet<string>): Promise<Extract<FromWorker, { type: 'session' }>> {
  const handle = await fsp.open(file, 'r');
  try {
    const { size } = await handle.stat();
    const facts = emptyFacts();
    const tree = createTree();
    const sessionId = path.basename(file, '.jsonl');
    let to = 0;
    while (to < size) {
      const buffer = await wholeLines(handle, to, size);
      if (buffer.length === 0) break;
      const read = createReading();
      readBuffer(buffer, read, sentPrompts);
      fold(facts, tree, read, sessionId);
      to += buffer.length;
    }
    return { type: 'session', file, facts, to, tree };
  } finally {
    await handle.close();
  }
}

const files = job.type === 'fill' ? transcripts(job.projects) : job.files;
const sentPrompts = new Set(job.sentPrompts);
for (const file of files) {
  try {
    const session = await readTranscript(file, sentPrompts);
    if (job.type === 'fill') delete session.tree;
    post(session);
  } catch (error) {
    post({ type: 'skipped', file, error: String(error) });
  }
}
