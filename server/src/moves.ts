import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { isDrivePath } from '@harness/protocol/executables';
import { findMoveTarget, type ListedSession, type MoveTarget, type SessionListEvent } from '@harness/protocol/sessions';
import { longFolder, projectFolderName } from './imports/imports.ts';
import { moveToRecycleBin, type RecycleBinHelper } from './recycle-bin.ts';

export type MoveResult = { folder: string; left: string[] };

export type Moves = {
  check(sessionId: string, folder: string | null): string | null;
  run(sessionId: string, folder: string): Promise<MoveResult>;
  whenIdle(sessionId: string, folder: string): string | null;
  moving(sessionId: string): boolean;
};

export function moveTargetOf(value: string, sessions: readonly ListedSession[]): MoveTarget {
  const projects = new Map<string, { path: string; name: string }>();
  for (const session of sessions) if (session.project !== null && !session.project.folderGone) projects.set(session.project.path, { path: session.project.path, name: session.project.name });
  return findMoveTarget(value, [...projects.values()]);
}

export const movedText = (result: MoveResult): string => `The Session moved to ${result.folder}.${result.left.length > 0 ? ` The Recycle Bin did not take its old Session folder, so it stays: ${result.left.join(', ')}` : ''}`;

export type MovesOptions = {
  db: DatabaseSync;
  claudeFolder: string;
  helper: RecycleBinHelper;
  sessions: {
    get(sessionId: string): ListedSession | undefined;
    list(): readonly ListedSession[];
    subscribe(listener: (event: SessionListEvent) => void): () => void;
    relist(sessionId: string): void;
  };
  refusal(sessionId: string): string | null;
  busy(sessionId: string): boolean;
  idle(sessionId: string): boolean;
  changes(listener: (sessionId: string) => void): () => void;
  notice(sessionId: string, text: string): void;
  stopEngine(sessionId: string): Promise<void>;
  listedMs?: number;
};

export function followFolder(db: DatabaseSync, sessionId: string, folder: string): void {
  db.prepare('UPDATE session_folders SET folder = ? WHERE session_id = ?').run(folder, sessionId);
  const launch = db.prepare('SELECT options FROM session_launch WHERE session_id = ?').get(sessionId)?.options;
  if (launch !== undefined) db.prepare('UPDATE session_launch SET options = ? WHERE session_id = ?').run(JSON.stringify({ ...(JSON.parse(String(launch)) as object), cwd: folder }), sessionId);
}

const samePath = (a: string, b: string): boolean => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

const isFolder = (folder: string): boolean => {
  try {
    return fs.statSync(folder).isDirectory();
  } catch {
    return false;
  }
};

async function sameFile(a: string, b: string): Promise<boolean> {
  const [left, right] = await Promise.all([fs.promises.readFile(a), fs.promises.readFile(b)]);
  return left.equals(right);
}

async function sameTree(from: string, to: string): Promise<string | null> {
  for (const entry of await fs.promises.readdir(from, { recursive: true, withFileTypes: true })) {
    const source = path.join(entry.parentPath, entry.name);
    const copy = path.join(to, path.relative(from, source));
    if (entry.isFile() && !(await sameFile(source, copy).catch(() => false))) return copy;
    if (entry.isSymbolicLink() && (await fs.promises.readlink(source)) !== (await fs.promises.readlink(copy).catch(() => null))) return copy;
  }
  return null;
}

export function createMoves(options: MovesOptions): Moves {
  const { db } = options;
  const projects = path.join(options.claudeFolder, 'projects');
  const running = new Set<string>();
  const selectFolder = db.prepare('SELECT folder FROM session_folders WHERE session_id = ?');
  const updateFolder = db.prepare('UPDATE session_folders SET folder = ? WHERE session_id = ?');
  const selectLaunch = db.prepare('SELECT options FROM session_launch WHERE session_id = ?');
  const updateLaunch = db.prepare('UPDATE session_launch SET options = ? WHERE session_id = ?');
  const carrySkip = db.prepare('INSERT INTO usage_skips (path, size) SELECT ?, size FROM usage_skips WHERE path = ? ON CONFLICT (path) DO UPDATE SET size = excluded.size');

  function check(sessionId: string, folder: string | null, busyOk = false): string | null {
    const listed = options.sessions.get(sessionId);
    if (listed === undefined) return 'The Session is not in the Session list.';
    if (listed.origin === 'app') return 'The Claude app keeps its own record of the folder of this Session, and the Harness does not change that record.';
    if (listed.worktree !== null && (listed.folder === null || isFolder(listed.folder))) return 'The Session runs in a git worktree, and its work is on the branch of that worktree.';
    const refused = options.refusal(sessionId) ?? (!busyOk && options.busy(sessionId) ? 'The Session is busy' : null);
    if (refused !== null) return refused;
    if (folder === null) return null;
    if (!isDrivePath(folder)) return 'Pick a folder on a drive of this PC.';
    if (!isFolder(folder)) return `The folder is not on this PC: ${folder}`;
    const name = projectFolderName(path.resolve(folder));
    if (name.length > longFolder) return 'Claude Code gives a folder with a path of more than 200 characters a hashed project folder name. Pick a folder with a shorter path.';
    if (listed.folder !== null && samePath(listed.folder, folder)) return 'The Session is already in this folder.';
    const target = path.join(projects, name);
    if (samePath(path.dirname(listed.file), target)) return 'Claude Code keeps this folder and the folder of the Session in one project folder, so the Session cannot move there.';
    const taken = [path.join(target, `${sessionId}.jsonl`), path.join(target, sessionId)].find((item) => fs.existsSync(item));
    if (taken !== undefined) return `A file of this Session is already in the target project folder: ${taken}`;
    return null;
  }

  function listed(sessionId: string, file: string): Promise<boolean> {
    const has = (): boolean => options.sessions.list().some((session) => session.sessionId === sessionId && samePath(session.file, file));
    if (has()) return Promise.resolve(true);
    return new Promise((resolve) => {
      const timer = setTimeout(() => done(false), options.listedMs ?? 20_000);
      const off = options.sessions.subscribe(() => {
        if (has()) done(true);
      });
      function done(value: boolean): void {
        clearTimeout(timer);
        off();
        resolve(value);
      }
    });
  }

  function setRows(sessionId: string, folder: string): () => void {
    const oldFolder = selectFolder.get(sessionId)?.folder;
    const oldLaunch = selectLaunch.get(sessionId)?.options;
    db.exec('BEGIN');
    try {
      if (oldFolder !== undefined) updateFolder.run(folder, sessionId);
      if (oldLaunch !== undefined) updateLaunch.run(JSON.stringify({ ...(JSON.parse(String(oldLaunch)) as object), cwd: folder }), sessionId);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    options.sessions.relist(sessionId);
    return () => {
      if (oldFolder !== undefined) updateFolder.run(oldFolder, sessionId);
      if (oldLaunch !== undefined) updateLaunch.run(oldLaunch, sessionId);
      options.sessions.relist(sessionId);
    };
  }

  async function bin(item: string): Promise<string | null> {
    const error = await moveToRecycleBin(options.helper, [item]).then(
      (results) => (results[0]?.result === 'failed' ? results[0].error : null),
      (failed: unknown) => (failed instanceof Error ? failed.message : String(failed)),
    );
    return fs.existsSync(item) ? (error ?? 'The Recycle Bin did not take it.') : null;
  }

  async function move(sessionId: string, folder: string): Promise<MoveResult> {
    await options.stopEngine(sessionId);
    const refused = check(sessionId, folder);
    if (refused !== null) throw new Error(refused);
    const session = options.sessions.get(sessionId);
    if (session === undefined) throw new Error('The Session is not in the Session list.');
    const oldFile = session.file;
    const oldDir = path.join(path.dirname(oldFile), sessionId);
    const target = path.join(projects, projectFolderName(folder));
    const newFile = path.join(target, `${sessionId}.jsonl`);
    const newDir = path.join(target, sessionId);
    const staging = path.join(target, `${sessionId}.moving`);
    const stagedFile = path.join(staging, `${sessionId}.jsonl`);
    const stagedDir = path.join(staging, sessionId);
    const placed: string[] = [];
    let undoRows = (): void => {};
    await fs.promises.mkdir(target, { recursive: true });
    await fs.promises.rm(staging, { recursive: true, force: true });
    await fs.promises.mkdir(staging);
    try {
      const data = await fs.promises.readFile(oldFile);
      const stamp = `${data.length > 0 && data.at(-1) !== 0x0a ? '\n' : ''}${JSON.stringify({ type: 'relocated', sessionId, relocatedCwd: folder })}\n`;
      const moved = Buffer.concat([data, Buffer.from(stamp)]);
      await fs.promises.writeFile(stagedFile, moved, { flag: 'wx' });
      const hasDir = isFolder(oldDir);
      if (hasDir) await fs.promises.cp(oldDir, stagedDir, { recursive: true, force: false, errorOnExist: true, verbatimSymlinks: true });
      if (!(await fs.promises.readFile(stagedFile)).equals(moved)) throw new Error(`The copy of the transcript is not the same as the transcript: ${stagedFile}`);
      const differs = hasDir ? await sameTree(oldDir, stagedDir) : null;
      if (differs !== null) throw new Error(`The copy of a Session file is not the same as the file: ${differs}`);
      const late = check(sessionId, folder);
      if (late !== null) throw new Error(late);
      if ((await fs.promises.stat(oldFile)).size !== data.length) throw new Error('The transcript changed during the move. Move the Session again when it is idle.');
      carrySkip.run(newFile, oldFile);
      if (hasDir) {
        await fs.promises.rename(stagedDir, newDir);
        placed.push(newDir);
      }
      await fs.promises.rename(stagedFile, newFile);
      placed.push(newFile);
      if (!(await listed(sessionId, newFile))) throw new Error('The Session list did not take the moved transcript in time.');
      undoRows = setRows(sessionId, folder);
      if ((await fs.promises.stat(oldFile)).size !== data.length) throw new Error('The transcript changed during the move. Move the Session again when it is idle.');
      const kept = await bin(oldFile);
      if (kept !== null) throw new Error(`The Recycle Bin did not take the old transcript: ${kept}`);
    } catch (error) {
      undoRows();
      for (const item of placed.reverse()) await fs.promises.rm(item, { recursive: true, force: true });
      throw new Error(`The Session stays in its Project. ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    } finally {
      await fs.promises.rm(staging, { recursive: true, force: true });
    }
    const left = isFolder(oldDir) && (await bin(oldDir)) !== null ? [oldDir] : [];
    options.sessions.relist(sessionId);
    return { folder, left };
  }

  async function run(sessionId: string, folder: string): Promise<MoveResult> {
    if (running.has(sessionId)) throw new Error('A move of this Session runs.');
    const refused = check(sessionId, path.resolve(folder));
    if (refused !== null) throw new Error(refused);
    running.add(sessionId);
    try {
      return await move(sessionId, path.resolve(folder));
    } finally {
      running.delete(sessionId);
    }
  }

  const wishes = new Map<string, string>();
  const settle = (sessionId: string): void => {
    const folder = wishes.get(sessionId);
    if (folder === undefined || !options.idle(sessionId)) return;
    wishes.delete(sessionId);
    void run(sessionId, folder).then(
      (result) => options.notice(sessionId, movedText(result)),
      (error: unknown) => options.notice(sessionId, error instanceof Error ? error.message : String(error)),
    );
  };
  options.changes(settle);

  return {
    check: (sessionId, folder) => (running.has(sessionId) ? 'A move of this Session runs.' : check(sessionId, folder === null ? null : path.resolve(folder))),
    run,
    moving: (sessionId) => running.has(sessionId),
    whenIdle(sessionId, folder) {
      const refused = running.has(sessionId) ? 'A move of this Session runs.' : check(sessionId, path.resolve(folder), true);
      if (refused !== null) return refused;
      wishes.set(sessionId, path.resolve(folder));
      queueMicrotask(() => settle(sessionId));
      return null;
    },
  };
}
