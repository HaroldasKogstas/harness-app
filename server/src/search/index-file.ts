import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const format = 3;
const walPragmas = 'PRAGMA journal_mode = WAL; PRAGMA journal_size_limit = 4194304';

const schema = [
  "CREATE VIRTUAL TABLE search USING fts5(session UNINDEXED, uuid UNINDEXED, block UNINDEXED, kind UNINDEXED, text, tokenize = 'trigram case_sensitive 0')",
  'CREATE TABLE sessions (id TEXT PRIMARY KEY)',
  'CREATE TABLE files (id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, session TEXT NOT NULL, size INTEGER NOT NULL, mtime REAL NOT NULL, read_to INTEGER NOT NULL, tail TEXT NOT NULL, names TEXT)',
  'CREATE TABLE keys (row INTEGER PRIMARY KEY, file INTEGER NOT NULL, uuid TEXT)',
  'CREATE INDEX keys_file ON keys (file, uuid)',
  `PRAGMA user_version = ${format}`,
];

const sides = 'CREATE TABLE IF NOT EXISTS sides (path TEXT PRIMARY KEY, stamp TEXT NOT NULL, main TEXT NOT NULL, subagents TEXT NOT NULL)';

function readable(file: string): DatabaseSync | undefined {
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file);
    db.exec(walPragmas);
    if (db.prepare('PRAGMA user_version').get()?.user_version === format) {
      db.prepare('SELECT count(*) FROM sessions').get();
      db.prepare("SELECT count(*) FROM search WHERE search MATCH 'index'").get();
      db.exec(sides);
      return db;
    }
  } catch {}
  db?.close();
  return undefined;
}

export function openIndexFile(file: string): DatabaseSync {
  const kept = fs.existsSync(file) ? readable(file) : undefined;
  if (kept !== undefined) return kept;
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(`${file}${suffix}`, { force: true });
  const db = new DatabaseSync(file);
  db.exec(walPragmas);
  for (const sql of [...schema, sides]) db.exec(sql);
  return db;
}
