import fs from 'node:fs';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import type { TranscriptFile } from '@harness/extension-api';
import { compareText } from '@harness/protocol/list-sort';
import { createReading, readBuffer } from '../transcript/lines.ts';
import { readAgentType, rowsOf } from './rows.ts';
import type { FillJob, FromFillWorker } from './usage-record.ts';
import { entries, wholeLinesAt } from '../transcript/chunks.ts';

const job = workerData as FillJob;
const post = (message: FromFillWorker): void => parentPort?.postMessage(message);
const sentPrompts = new Set(job.sentPrompts);
const done = new Set(job.done);

const bornAt = (file: string): number => fs.statSync(file, { throwIfNoEntry: false })?.birthtimeMs ?? 0;

type Session = { main: TranscriptFile | null; subagents: TranscriptFile[]; born: number };

function sessionsOf(projects: string): Session[] {
  const sessions = new Map<string, Session>();
  const sessionOf = (sessionId: string, born: number): Session => {
    let session = sessions.get(sessionId);
    if (session === undefined) {
      session = { main: null, subagents: [], born };
      sessions.set(sessionId, session);
    }
    return session;
  };
  for (const project of entries(projects).filter((entry) => entry.isDirectory())) {
    const folder = path.join(projects, project.name);
    for (const entry of entries(folder)) {
      const full = path.join(folder, entry.name);
      if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        const sessionId = entry.name.slice(0, -'.jsonl'.length);
        const session = sessionOf(sessionId, bornAt(full));
        session.main = { path: full, kind: 'transcript', projectFolder: project.name, sessionId };
        session.born = bornAt(full);
      } else if (entry.isDirectory() && entry.name !== 'memory') {
        const subagents = path.join(full, 'subagents');
        for (const name of entries(subagents).map((item) => item.name).sort()) {
          const agentId = /^agent-(.+)\.jsonl$/.exec(name)?.[1];
          if (agentId !== undefined) sessionOf(entry.name, bornAt(full)).subagents.push({ path: path.join(subagents, name), kind: 'subagent', projectFolder: project.name, sessionId: entry.name, agentId });
        }
      }
    }
  }
  return [...sessions.values()].sort((a, b) => a.born - b.born || compareText(a.main?.path ?? '', b.main?.path ?? ''));
}

function readFile(file: TranscriptFile): string | undefined {
  const agentType = file.kind === 'subagent' ? readAgentType(file.path) : null;
  let skip = job.skips[file.path] ?? 0;
  const fd = fs.openSync(file.path, 'r');
  try {
    const { size } = fs.fstatSync(fd);
    const toolNames = new Map<string, string>();
    let entrypoint: string | undefined;
    let from = 0;
    while (from < size) {
      const end = from < skip ? Math.min(skip, size) : size;
      const buffer = wholeLinesAt(fd, from, end);
      if (buffer.length === 0) {
        if (end === size) break;
        skip = from;
        continue;
      }
      const reading = createReading(toolNames);
      readBuffer(buffer, reading, file.kind === 'transcript' ? sentPrompts : undefined);
      entrypoint ??= reading.entrypoint;
      if (from >= skip) post({ type: 'rows', rows: rowsOf(reading.lines, file, agentType) });
      from += buffer.length;
    }
    return entrypoint;
  } finally {
    fs.closeSync(fd);
  }
}

const sessions = sessionsOf(job.projects);
post({ type: 'total', total: sessions.length });
let partialBefore: number | null = null;
for (const session of sessions) {
  for (const file of [...(session.main === null ? [] : [session.main]), ...session.subagents]) {
    if (done.has(file.path)) continue;
    try {
      const entrypoint = readFile(file);
      const changed = fs.statSync(file.path).mtimeMs;
      if (file.kind === 'transcript' && entrypoint === 'cli' && (partialBefore === null || changed < partialBefore)) partialBefore = changed;
      post({ type: 'file-done', file: file.path });
    } catch (error) {
      post({ type: 'skipped', file: file.path, error: String(error) });
    }
  }
  post({ type: 'session-done' });
}
post({ type: 'done', partialBefore });
