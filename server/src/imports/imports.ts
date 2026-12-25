import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import type { SessionEvent } from '@harness/protocol';
import { isDrivePath } from '@harness/protocol/executables';
import type { ImportedRecord, ImportFacts, ImportPlan, SessionLink } from '@harness/protocol/sessions';
import type { ImportJob } from './worker.ts';

export type Imports = {
  inspect(file: string): Promise<ImportPlan>;
  write(input: { file: string; folder: string; copy: boolean }, progress?: (done: number, total: number) => void): Promise<{ sessionId: string }>;
  record(sessionId: string): ImportedRecord | null;
  link(sessionId: string): SessionLink | null;
  resumeFailed(sessionId: string, reason: string | null): void;
};

export type ImportsOptions = {
  db: DatabaseSync;
  claudeFolder: string;
  rename(sessionId: string, name: string, folder: string): Promise<void>;
  skip(file: string, size: number): void;
  listed(sessionId: string): Promise<void>;
  now?: () => number;
};

type Done = { type: 'done'; facts: ImportFacts; side?: string[]; transcript?: string; size?: number; written?: Array<{ path: string; size: number }> };

function runJob(job: ImportJob, progress: (done: number, total: number) => void = () => {}): Promise<Done> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { workerData: job });
    worker.on('message', (message: Done | { type: 'progress'; done: number; total: number } | { type: 'error'; message: string }) => {
      if (message.type === 'progress') progress(message.done, message.total);
      else if (message.type === 'done') resolve(message);
      else reject(new Error(message.message));
    });
    worker.on('error', reject);
    worker.on('exit', (code) => {
      if (code !== 0) reject(new Error(`The import stopped with code ${code}. Try again.`));
    });
  });
}

export function listedSoon(sessions: { get(sessionId: string): { name: string | null } | undefined; subscribe(listener: (event: { type: string; session?: { sessionId: string } }) => void): () => void }, sessionId: string, ms = 15_000, title?: string): Promise<void> {
  const has = (): boolean => {
    const session = sessions.get(sessionId);
    return session !== undefined && (title === undefined || session.name?.trim() === title.trim());
  };
  if (has()) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    const off = sessions.subscribe((event) => {
      if (event.session?.sessionId === sessionId && has()) done();
    });
    function done(): void {
      clearTimeout(timer);
      off();
      resolve();
    }
  });
}

export function watchFirstStart(subscribe: (listener: (event: SessionEvent) => void) => () => void, record: ImportedRecord, engineVersion: string, report: (reason: string | null) => void): void {
  const off = subscribe((event) => {
    if (event.type === 'ready') {
      off();
      if (record.resumeFailed !== null) report(null);
    } else if (event.type === 'stopped') {
      off();
      if (event.reason.startsWith('Claude Code stopped:')) report(`This imported Session cannot resume here. Its transcript comes from Claude Code ${record.engineVersion ?? 'of an unknown version'}, and this Harness runs Claude Code ${engineVersion}. ${event.reason}`);
    }
  });
}

export const projectFolderName = (folder: string): string => folder.replace(/[^a-zA-Z0-9]/g, '-');

export const longFolder = 200;

export function createImports(options: ImportsOptions): Imports {
  const { db } = options;
  const now = options.now ?? Date.now;
  const projects = path.join(options.claudeFolder, 'projects');
  const insert = db.prepare('INSERT INTO imported_sessions (session_id, imported_at, file_name, size, folder, link, engine_version) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (session_id) DO UPDATE SET imported_at = excluded.imported_at, file_name = excluded.file_name, size = excluded.size, folder = excluded.folder, link = excluded.link, engine_version = excluded.engine_version');
  const select = db.prepare('SELECT imported_at, file_name, link, engine_version, resume_failed FROM imported_sessions WHERE session_id = ?');
  const updateFailed = db.prepare('UPDATE imported_sessions SET resume_failed = ? WHERE session_id = ?');
  const deleteFolder = db.prepare('DELETE FROM session_folders WHERE session_id = ?');
  const deleteOrigin = db.prepare('DELETE FROM session_origins WHERE session_id = ?');
  const deleteImport = db.prepare('DELETE FROM imported_sessions WHERE session_id = ?');
  const upsertFolder = db.prepare('INSERT INTO session_folders (session_id, folder) VALUES (?, ?) ON CONFLICT (session_id) DO UPDATE SET folder = excluded.folder');
  const upsertOrigin = db.prepare('INSERT INTO session_origins (session_id, origin, device) VALUES (?, ?, ?) ON CONFLICT (session_id) DO UPDATE SET origin = excluded.origin, device = excluded.device');

  const taken = (sessionId: string): boolean => fs.existsSync(projects) && fs.readdirSync(projects, { withFileTypes: true }).some((entry) => entry.isDirectory() && fs.existsSync(path.join(projects, entry.name, `${sessionId}.jsonl`)));

  return {
    async inspect(file) {
      const { facts } = await runJob({ op: 'inspect', file });
      return { ...facts, file, folder: facts.cwd !== null && isDrivePath(facts.cwd) && fs.existsSync(facts.cwd) ? facts.cwd : null, taken: taken(facts.sessionId) };
    },
    async write({ file, folder: typed, copy }, progress) {
      if (!isDrivePath(typed.trim())) throw new Error(`Give the full path of the target folder with its drive letter, not "${typed.trim()}".`);
      const folder = path.resolve(typed.trim());
      if (fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory() !== true) throw new Error(`The target folder is not on this PC: ${folder}`);
      const name = projectFolderName(folder);
      if (name.length > longFolder) throw new Error('The path of this folder is too long. Pick a folder with a shorter path.');
      const { facts, side = [] } = await runJob({ op: 'inspect', file });
      if (!copy && taken(facts.sessionId)) throw new Error('A Session with this ID is already on this PC. Open it, or import a copy.');
      const sessionId = copy ? randomUUID() : facts.sessionId;
      db.exec('BEGIN');
      try {
        upsertFolder.run(sessionId, folder);
        upsertOrigin.run(sessionId, facts.origin, facts.device);
        insert.run(sessionId, now(), path.basename(file), facts.size, folder, facts.link === null ? null : JSON.stringify(facts.link), facts.engineVersion);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      const projectDir = path.join(projects, name);
      for (const item of [`${sessionId}.jsonl`, ...side.filter((entry) => entry.endsWith('.jsonl')).map((entry) => path.join(sessionId, ...entry.split('/')))]) options.skip(path.join(projectDir, item), Number.MAX_SAFE_INTEGER);
      let done: Done;
      try {
        done = await runJob({ op: 'write', file, projectDir: path.join(projects, name), sessionId }, progress);
      } catch (error) {
        for (const statement of [deleteFolder, deleteOrigin, deleteImport]) statement.run(sessionId);
        throw error;
      }
      for (const item of done.written ?? []) options.skip(item.path, item.size);
      await options.listed(sessionId);
      if (copy) await options.rename(sessionId, `${facts.name ?? sessionId.slice(0, 8)} (copy)`, folder);
      return { sessionId };
    },
    record(sessionId) {
      const row = select.get(sessionId);
      return row === undefined ? null : { at: Number(row.imported_at), file: String(row.file_name), engineVersion: row.engine_version == null ? null : String(row.engine_version), resumeFailed: row.resume_failed == null ? null : String(row.resume_failed) };
    },
    resumeFailed(sessionId, reason) {
      updateFailed.run(reason, sessionId);
    },
    link(sessionId) {
      const row = select.get(sessionId);
      if (row?.link == null) return null;
      try {
        return JSON.parse(String(row.link)) as SessionLink;
      } catch {
        return null;
      }
    },
  };
}
