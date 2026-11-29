import fs from 'node:fs';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { readImport, withSessionId } from './bundle-file.ts';

export type ImportJob = { op: 'inspect'; file: string } | { op: 'write'; file: string; projectDir: string; sessionId: string };

const job = workerData as ImportJob;

try {
  const { facts, files } = readImport(job.file);
  if (job.op === 'inspect') parentPort?.postMessage({ type: 'done', facts, side: files.side.map((side) => side.name) });
  else {
    const copy = job.sessionId !== facts.sessionId;
    const inside = (target: string): string => {
      const relative = path.relative(job.projectDir, target);
      if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error(`The import would write outside its project folder: ${target}`);
      return target;
    };
    const transcript = inside(path.join(job.projectDir, `${job.sessionId}.jsonl`));
    const folder = inside(path.join(job.projectDir, job.sessionId));
    const staging = inside(path.join(job.projectDir, `${job.sessionId}.importing`));
    const total = files.side.length + 1;
    const made: string[] = [];
    const makeFolder = (target: string): void => {
      const first = fs.mkdirSync(target, { recursive: true });
      if (first !== undefined) made.push(first);
    };
    const sides = files.side.map((side) => ({ ...side, target: inside(path.join(folder, ...side.name.split('/'))), staged: path.join(staging, job.sessionId, ...side.name.split('/')) }));
    try {
      makeFolder(job.projectDir);
      fs.rmSync(staging, { recursive: true, force: true });
      fs.mkdirSync(staging);
      for (const [index, side] of sides.entries()) {
        fs.mkdirSync(path.dirname(side.staged), { recursive: true });
        fs.writeFileSync(side.staged, copy && side.name.endsWith('.jsonl') ? withSessionId(side.data, job.sessionId) : side.data);
        parentPort?.postMessage({ type: 'progress', done: index + 1, total });
      }
      const stagedTranscript = path.join(staging, `${job.sessionId}.jsonl`);
      fs.writeFileSync(stagedTranscript, copy ? withSessionId(files.transcript, job.sessionId) : files.transcript);
      if (sides.length > 0 && !fs.existsSync(folder)) {
        fs.renameSync(path.join(staging, job.sessionId), folder);
        made.push(folder);
      } else
        for (const side of sides) {
          if (fs.existsSync(side.target)) {
            if (fs.readFileSync(side.target).equals(fs.readFileSync(side.staged))) continue;
            throw new Error(`A file of this Session is already on this PC: ${side.target}`);
          }
          makeFolder(path.dirname(side.target));
          fs.renameSync(side.staged, side.target);
          made.push(side.target);
        }
      if (fs.existsSync(transcript)) throw new Error(`A Session with this ID is already on this PC: ${transcript}`);
      fs.renameSync(stagedTranscript, transcript);
      made.push(transcript);
    } catch (error) {
      for (const item of made.reverse()) fs.rmSync(item, { recursive: true, force: true });
      throw error;
    } finally {
      fs.rmSync(staging, { recursive: true, force: true });
    }
    const written = [...sides.filter((side) => side.name.endsWith('.jsonl')).map((side) => side.target), transcript];
    parentPort?.postMessage({ type: 'done', facts, transcript, size: fs.statSync(transcript).size, written: written.map((item) => ({ path: item, size: fs.statSync(item).size })) });
  }
} catch (error) {
  parentPort?.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
}
