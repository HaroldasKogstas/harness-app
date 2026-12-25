import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Log } from '@harness/protocol/log';

export type Migration = { number: number; sql: string };

export type SideStore = { db: DatabaseSync; version: number; restored: string | null; close(): void };

function versionOf(db: DatabaseSync): number {
  return Number(db.prepare('PRAGMA user_version').get()?.user_version);
}

function migrate(db: DatabaseSync, pending: Migration[]): void {
  const last = pending.at(-1);
  if (last === undefined) return;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const migration of pending) db.exec(migration.sql);
    db.exec(`PRAGMA user_version = ${last.number}`);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

const keptCopies = 5;

export function copySideStore(db: DatabaseSync, copiesDir: string, version: number, log: Log): void {
  fs.mkdirSync(copiesDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  db.prepare('VACUUM INTO ?').run(path.join(copiesDir, `side-store-${stamp}-v${version}.db`));
  const old = fs
    .readdirSync(copiesDir)
    .filter((name) => /^side-store-.+\.db$/.test(name))
    .sort()
    .slice(0, -keptCopies);
  for (const name of old) {
    try {
      fs.rmSync(path.join(copiesDir, name));
    } catch (error) {
      log('side-store-copy-delete-failed', { file: name, error: String(error) });
    }
  }
}

const damageCodes = new Set([11, 26]);

const isDamage = (error: unknown): boolean => damageCodes.has(Number((error as { errcode?: number }).errcode) & 0xff);

function openFile(file: string): DatabaseSync {
  const db = new DatabaseSync(file, { timeout: 5000 });
  try {
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA journal_size_limit = 4194304; PRAGMA secure_delete = ON');
    db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

const withLogs = (file: string): string[] => [file, `${file}-wal`, `${file}-shm`];

function openOrRestore(file: string, copiesDir: string, log: Log): { db: DatabaseSync; restored: string | null } {
  const copies = fs.existsSync(copiesDir) ? fs.readdirSync(copiesDir).filter((name) => /^side-store-.+\.db$/.test(name)).sort().reverse() : [];
  if (fs.existsSync(file) || copies.length === 0) {
    try {
      return { db: openFile(file), restored: null };
    } catch (error) {
      if (!isDamage(error)) throw error;
      log('side-store-damaged', { error: String(error) });
      fs.mkdirSync(copiesDir, { recursive: true });
      const kept = path.join(copiesDir, `damaged-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
      withLogs(file).forEach((from, index) => fs.existsSync(from) && fs.renameSync(from, withLogs(kept)[index] as string));
    }
  }
  for (const name of copies) {
    try {
      fs.copyFileSync(path.join(copiesDir, name), file);
      const db = openFile(file);
      log('side-store-restored', { copy: name });
      return { db, restored: name };
    } catch (error) {
      if (!isDamage(error)) throw error;
      for (const left of withLogs(file)) fs.rmSync(left, { force: true });
    }
  }
  return { db: openFile(file), restored: '' };
}

export function openSideStore(dataDir: string, migrations: Migration[], log: Log = () => {}): SideStore {
  fs.mkdirSync(dataDir, { recursive: true });
  const { db, restored } = openOrRestore(path.join(dataDir, 'side-store.db'), path.join(dataDir, 'side-store-copies'), log);
  const from = versionOf(db);
  const pending = migrations.filter((migration) => migration.number > from);
  if (pending.length > 0 && from > 0) copySideStore(db, path.join(dataDir, 'side-store-copies'), from, log);
  migrate(db, pending);
  return { db, version: versionOf(db), restored, close: () => db.close() };
}

export type SessionTable = { table: string; column: string; keptAfterDelete?: boolean };

export const sessionTables: SessionTable[] = [
  { table: 'session_origins', column: 'session_id' },
  { table: 'session_folders', column: 'session_id' },
  { table: 'imported_sessions', column: 'session_id' },
  { table: 'dialog_runs', column: 'session_id' },
  { table: 'sent_prompts', column: 'session_id' },
  { table: 'chat_scroll', column: 'session_id' },
  { table: 'chat_views', column: 'session_id' },
  { table: 'closed_questions', column: 'session_id' },
  { table: 'context_windows', column: 'session_id' },
  { table: 'session_grants', column: 'session_id' },
  { table: 'turn_records', column: 'session_id' },
  { table: 'queued_prompts', column: 'session_id' },
  { table: 'unsent_drafts', column: 'session_id' },
  { table: 'terminals', column: 'session_id' },
  { table: 'session_panes', column: 'session_id' },
  { table: 'terminal_panes', column: 'session_id' },
  { table: 'terminal_fallbacks', column: 'session_id' },
  { table: 'session_mcp_off', column: 'session_id' },
  { table: 'task_starts', column: 'session_id' },
  { table: 'drafts', column: 'owner' },
  { table: 'stashes', column: 'owner' },
  { table: 'usage_sessions', column: 'session_id', keptAfterDelete: true },
  { table: 'usage_replies', column: 'session_id', keptAfterDelete: true },
  { table: 'usage_prompts', column: 'session_id', keptAfterDelete: true },
  { table: 'usage_turns', column: 'session_id', keptAfterDelete: true },
  { table: 'usage_compactions', column: 'session_id', keptAfterDelete: true },
  { table: 'usage_api_errors', column: 'session_id', keptAfterDelete: true },
  { table: 'usage_limit_hits', column: 'session_id', keptAfterDelete: true },
  { table: 'usage_reply_texts', column: 'session_id', keptAfterDelete: true },
  { table: 'tabs', column: 'session_id', keptAfterDelete: true },
  { table: 'session_launch', column: 'session_id' },
  { table: 'fork_links', column: 'session_id', keptAfterDelete: true },
  { table: 'accepted_processes', column: 'session_id' },
  { table: 'worktrees', column: 'session_id', keptAfterDelete: true },
  { table: 'session_seen', column: 'session_id' },
  { table: 'session_marks', column: 'session_id' },
  { table: 'rewind_points', column: 'session_id' },
  { table: 'deleted_sessions', column: 'session_id' },
  { table: 'keep_going', column: 'session_id' },
  { table: 'keep_warm', column: 'session_id' },
  { table: 'made_names', column: 'session_id' },
  { table: 'tool_sessions', column: 'session_id' },
  { table: 'side_chat', column: 'session_id' },
  { table: 'keep_warm_events', column: 'session_id' },
  { table: 'side_chat_threads', column: 'session_id' },
  { table: 'remote_control', column: 'session_id' },
  { table: 'compact_windows', column: 'session_id' },
  { table: 'budgets', column: 'session_id' },
  { table: 'admin_mode', column: 'session_id' },
  { table: 'agent_waits', column: 'session_id' },
];

export function addSessionTables(tables: readonly SessionTable[]): void {
  for (const table of tables) if (!sessionTables.some((listed) => listed.table === table.table)) sessionTables.push(table);
}

const presentSessionTables = (db: DatabaseSync): SessionTable[] =>
  sessionTables.filter(({ table, column }) => db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get(table, column) !== undefined);

export function deleteSessionRows(db: DatabaseSync, sessionId: string): void {
  const tables = presentSessionTables(db).filter(({ keptAfterDelete }) => keptAfterDelete !== true);
  db.exec('BEGIN');
  try {
    for (const { table, column } of tables) db.prepare(`DELETE FROM ${table} WHERE ${column} = ?`).run(sessionId);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function moveSessionRows(db: DatabaseSync, moves: ReadonlyArray<{ from: string; to: string }>): void {
  if (moves.length === 0) return;
  const tables = presentSessionTables(db);
  db.exec('BEGIN');
  try {
    for (const { from, to } of moves) {
      for (const { table, column } of tables) db.prepare(`UPDATE OR REPLACE ${table} SET ${column} = ? WHERE ${column} = ?`).run(to, from);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
