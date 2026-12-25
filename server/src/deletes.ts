import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { DeletePlan, DeleteResult, SessionFiles } from '@harness/protocol/sessions';
import type { ListedSession } from '@harness/protocol/sessions';
import { moveToRecycleBin, type RecycleBinHelper } from './recycle-bin.ts';
import { deleteSessionRows } from './side-store.ts';
import type { CopiedFile } from './copied-part.ts';

export const keptDays = 30;

const dayMs = 24 * 60 * 60 * 1000;

const sessionFolders = ['file-history', 'session-env', 'tasks', 'debug', 'uploads', 'image-cache', 'dev-mods', 'transcripts'];

export type Deletes = {
  files(sessionId: string): Promise<SessionFiles>;
  plan(sessionIds: readonly string[], options?: DeleteOptions): Promise<DeletePlan>;
  run(sessionIds: readonly string[], options?: DeleteOptions): Promise<DeleteResult>;
  cleanup(): void;
  deleted(sessionId: string): boolean;
};

export type DeleteOptions = { storage?: boolean };

export type DeletesOptions = {
  db: DatabaseSync;
  claudeFolder: string;
  temp: string;
  dataDir?: string;
  helper: RecycleBinHelper;
  sessions: {
    get(sessionId: string): ListedSession | undefined;
    list(): readonly ListedSession[];
    olderFiles(sessionId: string): readonly string[];
    forks(sessionId: string): readonly string[];
    relist(sessionId: string): void;
    removing?(files: readonly string[]): () => void;
  };
  refusal(sessionId: string): string | null;
  storageRefusal?(sessionId: string): string | null;
  stopEngine(sessionId: string): Promise<void>;
  copiedPart(forkId: string, sourceId: string): Promise<CopiedFile[]>;
  now?: () => number;
};

async function sizeOf(target: string): Promise<number> {
  const stat = await fs.promises.lstat(target).catch(() => null);
  if (stat === null) return 0;
  if (!stat.isDirectory()) return stat.size;
  const entries = await fs.promises.readdir(target).catch(() => []);
  let total = 0;
  for (const entry of entries) total += await sizeOf(path.join(target, entry));
  return total;
}

async function named(folder: string, sessionId: string): Promise<string[]> {
  const entries = await fs.promises.readdir(folder).catch(() => [] as string[]);
  return entries.filter((entry) => entry === sessionId || entry.startsWith(`${sessionId}.`)).map((entry) => path.join(folder, entry));
}

async function copyMissing(files: readonly CopiedFile[], to: string): Promise<void> {
  for (const file of files) {
    const target = path.join(to, ...file.name.split('/'));
    if (fs.existsSync(target)) continue;
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.copyFile(file.from, target, fs.constants.COPYFILE_EXCL);
  }
}

const tempsKeptMs = 5000;

type Moved = { binned: string[]; lost: string[]; unsure: string[] };

function keptReason(why: string, moved: Moved): string {
  return [
    /[.!?]$/.test(why) ? why : `${why}.`,
    moved.binned.length === 0 ? '' : `Restore these from the Recycle Bin: ${moved.binned.join(', ')}.`,
    moved.unsure.length === 0 ? '' : `These left their place, so look for them in the Recycle Bin: ${moved.unsure.join(', ')}.`,
    moved.lost.length > 0 ? `These are deleted for good, because the Recycle Bin did not keep them: ${moved.lost.join(', ')}.` : moved.unsure.length === 0 ? 'Nothing was deleted for good.' : '',
  ]
    .filter((part) => part !== '')
    .join(' ');
}

export function createDeletes(options: DeletesOptions): Deletes {
  const { db } = options;
  const now = options.now ?? Date.now;
  const relink = db.prepare('INSERT INTO fork_links (session_id, source, fork_point) VALUES (?, ?, ?) ON CONFLICT (session_id) DO UPDATE SET source = excluded.source, fork_point = excluded.fork_point');
  const isDeleted = db.prepare('SELECT session_id FROM deleted_sessions WHERE session_id = ?');
  const record = db.prepare('INSERT INTO deleted_sessions (session_id, deleted_at) VALUES (?, ?) ON CONFLICT (session_id) DO UPDATE SET deleted_at = excluded.deleted_at');

  const idsOf = (sessionId: string): string[] => [sessionId, ...options.sessions.olderFiles(sessionId).map((file) => path.basename(file, '.jsonl'))];
  const refusalOf = (sessionId: string, deleteOptions: DeleteOptions): string | null =>
    idsOf(sessionId).reduce<string | null>((found, id) => found ?? options.refusal(id), null) ?? (deleteOptions.storage === true ? (options.storageRefusal?.(sessionId) ?? null) : null);

  let tempList: { at: number; names: Promise<string[]> } | null = null;
  const tempFolders = (): Promise<string[]> => {
    if (tempList === null || now() - tempList.at > tempsKeptMs) tempList = { at: now(), names: fs.promises.readdir(path.join(options.temp, 'claude')).catch(() => [] as string[]) };
    return tempList.names;
  };

  async function transcriptsOf(sessionId: string): Promise<{ transcripts: string[]; side: string[] }> {
    const listed = options.sessions.get(sessionId);
    if (listed === undefined) return { transcripts: [], side: [] };
    const ids = idsOf(sessionId);
    const transcripts = [listed.file, ...options.sessions.olderFiles(sessionId)];
    const side: string[] = [];
    const temps = await tempFolders();
    for (const [index, id] of ids.entries()) {
      const folder = path.dirname(transcripts[index] ?? listed.file);
      side.push(...(await named(folder, id)).filter((item) => !transcripts.includes(item)));
      for (const name of sessionFolders) side.push(...(await named(path.join(options.claudeFolder, name), id)));
      for (const hash of temps) side.push(...(await named(path.join(options.temp, 'claude', hash), id)));
    }
    return { transcripts, side };
  }

  async function files(sessionId: string): Promise<SessionFiles> {
    const { transcripts, side } = await transcriptsOf(sessionId);
    const all = await Promise.all([...side, ...transcripts].filter((item) => fs.existsSync(item)).map(async (item) => ({ path: item, size: await sizeOf(item) })));
    return { files: all, size: all.reduce((sum, item) => sum + item.size, 0) };
  }

  const running = new Set<string>();
  const sizes = new Map<string, number>();

  async function deleteOne(sessionId: string, deleteOptions: DeleteOptions): Promise<string | null> {
    const { transcripts, side } = await transcriptsOf(sessionId);
    sizes.set(sessionId, (await files(sessionId)).size);
    const link = options.sessions.get(sessionId)?.link;
    const forks = options.sessions.forks(sessionId);
    for (const forkId of forks) {
      const forkFile = options.sessions.get(forkId)?.file;
      if (forkFile !== undefined) await copyMissing(await options.copiedPart(forkId, sessionId), path.join(path.dirname(forkFile), forkId));
    }
    const refused = refusalOf(sessionId, deleteOptions);
    if (refused !== null) return refused;
    await options.stopEngine(sessionId);
    const moved: Moved = { binned: [], lost: [], unsure: [] };
    const move = async (items: string[], failed: string): Promise<string | null> => {
      const late = refusalOf(sessionId, deleteOptions);
      if (late !== null) return keptReason(late, moved);
      const present = items.filter((item) => fs.existsSync(item));
      if (present.length === 0) return null;
      try {
        const results = await moveToRecycleBin(options.helper, present);
        moved.binned.push(...results.flatMap((item) => (item.result === 'recycled' ? [item.path] : [])));
        moved.lost.push(...results.flatMap((item) => (item.result === 'gone' ? [item.path] : [])));
        return results.every((item) => item.result === 'recycled' || item.result === 'missing') ? null : keptReason(failed, moved);
      } catch (error) {
        moved.unsure.push(...present.filter((item) => !fs.existsSync(item)));
        return keptReason(`${failed} The Recycle Bin helper stopped: ${error instanceof Error ? error.message : String(error)}`, moved);
      }
    };
    const first = await move(side, 'The Recycle Bin did not take every file, so the transcript stays.');
    if (first !== null) return first;
    const removed = options.sessions.removing?.(transcripts);
    const last = await move(transcripts, 'The Recycle Bin did not take the transcript.').finally(() => removed?.());
    if (last !== null) return last;
    record.run(sessionId, now());
    if (link?.kind === 'fork')
      for (const forkId of forks) {
        relink.run(forkId, link.source, link.forkPoint);
        options.sessions.relist(forkId);
      }
    return null;
  }

  return {
    files,
    deleted: (sessionId) => options.sessions.get(sessionId) === undefined && isDeleted.get(sessionId) !== undefined,
    async plan(sessionIds, deleteOptions = {}) {
      const sessions = await Promise.all(
        sessionIds.map(async (sessionId) => {
          const listed = options.sessions.get(sessionId);
          const warnings = [
            ...(listed?.origin === 'app' ? ['Stays in the list of the Claude app.'] : []),
            ...(options.sessions.forks(sessionId).length > 0 ? ['The Forks stay: they get their own copy of the files first.'] : []),
          ];
          const refused = listed === undefined ? 'The Session is not in the Session list.' : refusalOf(sessionId, deleteOptions);
          return { sessionId, name: listed?.name ?? null, refused, warnings, ...(await files(sessionId)) };
        }),
      );
      const taken = sessions.filter((item) => item.refused === null);
      return { sessions, count: taken.length, size: taken.reduce((sum, item) => sum + item.size, 0) };
    },
    async run(sessionIds, deleteOptions = {}) {
      const result: DeleteResult = { moved: [], kept: [], size: 0 };
      for (const sessionId of sessionIds) {
        const refused = options.sessions.get(sessionId) === undefined ? 'The Session is not in the Session list.' : running.has(sessionId) ? 'A Delete of this Session is running.' : refusalOf(sessionId, deleteOptions);
        if (refused !== null) {
          result.kept.push({ sessionId, reason: refused });
          continue;
        }
        running.add(sessionId);
        try {
          const reason = await deleteOne(sessionId, deleteOptions);
          if (reason !== null) result.kept.push({ sessionId, reason });
          else {
            result.moved.push(sessionId);
            result.size += sizes.get(sessionId) ?? 0;
          }
        } catch (error) {
          result.kept.push({ sessionId, reason: `The Delete stopped: ${error instanceof Error ? error.message : String(error)}` });
        } finally {
          running.delete(sessionId);
          sizes.delete(sessionId);
        }
      }
      return result;
    },
    cleanup() {
      const listed = new Set(options.sessions.list().map((session) => session.sessionId));
      const rows = db.prepare('SELECT session_id, deleted_at FROM deleted_sessions').all() as Array<{ session_id: string; deleted_at: number }>;
      for (const row of rows) {
        if (listed.has(row.session_id)) {
          db.prepare('DELETE FROM deleted_sessions WHERE session_id = ?').run(row.session_id);
          continue;
        }
        if (now() - row.deleted_at < keptDays * dayMs) continue;
        deleteSessionRows(db, row.session_id);
        if (options.dataDir !== undefined) for (const part of ['attachments', 'terminal-output']) fs.rmSync(path.join(options.dataDir, part, row.session_id), { recursive: true, force: true });
      }
    },
  };
}
