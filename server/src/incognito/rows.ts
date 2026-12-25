import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';

type Row = Record<string, unknown>;

export type KeptRows = Record<string, Row[]>;

type Store = { key: string; db: DatabaseSync; names: Set<string>; words: Set<string>; tables: Set<string>; statements: Map<string, StatementSync> };

export type MemoryRows = {
  db: DatabaseSync;
  apart: DatabaseSync;
  open(key: string, names: readonly string[], words?: readonly string[]): void;
  name(key: string, names: readonly string[], words?: readonly string[]): void;
  takeForm(key: string): void;
  giveForm(key: string): void;
  end(key: string): void;
  holds(name: string): boolean;
  dump(key: string): KeptRows;
  restore(key: string, rows: KeptRows): void;
};

type Statement = { sql: string; adds: boolean; reads: boolean; removes: boolean; tables: readonly string[] };

const firstOwnId = 1_000_000_000_000;

const formTables = [
  { table: 'drafts', column: 'owner' },
  { table: 'stashes', column: 'owner' },
  { table: 'unsent_drafts', column: 'owner' },
  { table: 'tabs', column: 'id' },
] as const;

function statementOf(sql: string): Statement {
  const verb = /^\s*(\w+)/.exec(sql)?.[1]?.toUpperCase() ?? '';
  const tables = [...sql.matchAll(/\b(?:FROM|JOIN|INTO|UPDATE(?:\s+OR\s+\w+)?)\s+"?(\w+)"?/gi)].map((match) => (match[1] ?? '').toLowerCase());
  return { sql, adds: verb === 'INSERT' || verb === 'REPLACE', reads: verb === 'SELECT' || verb === 'WITH' || verb === 'PRAGMA', removes: verb === 'DELETE', tables };
}

const emptyTries = [200, 1000, 5000, 30_000];

const textsIn = (params: readonly unknown[]): string[] =>
  params.flatMap((param) => (typeof param === 'string' ? [param] : param !== null && typeof param === 'object' && !ArrayBuffer.isView(param) ? Object.values(param).filter((value): value is string => typeof value === 'string') : []));

export function openMemoryRows(file: DatabaseSync, changed: (key: string) => void = () => {}): MemoryRows {
  const stores = new Map<string, Store>();
  const ended = { names: new Set<string>(), words: new Set<string>() };

  function emptyLog(tries = 0): void {
    const kept = Number(file.prepare('PRAGMA busy_timeout').get()?.timeout);
    file.exec('PRAGMA busy_timeout = 0');
    const { busy } = file.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get() ?? {};
    file.exec(`PRAGMA busy_timeout = ${kept}`);
    const wait = emptyTries[tries];
    if (busy !== 0 && wait !== undefined) setTimeout(() => file.isOpen && emptyLog(tries + 1), wait).unref();
  }

  function memory(count: number): DatabaseSync {
    const db = new DatabaseSync(':memory:');
    db.exec('PRAGMA page_size = 512');
    const parts = file.prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END").all();
    for (const part of parts) db.exec(String(part.sql));
    for (const part of parts) {
      if (part.type === 'table' && /\bAUTOINCREMENT\b/i.test(String(part.sql))) db.prepare('INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)').run(String(part.name), firstOwnId + count * 1_000_000);
    }
    return db;
  }

  let opened = 0;

  function dumpOf(store: Store): KeptRows {
    return Object.fromEntries([...store.tables].flatMap((table) => {
      const rows = store.db.prepare(`SELECT * FROM "${table}"`).all() as Row[];
      return rows.length === 0 ? [] : [[table, rows.map((row) => ({ ...row }))]];
    }));
  }

  function fillIn(db: DatabaseSync, rows: KeptRows): string[] {
    return Object.entries(rows).flatMap(([table, list]) => {
      const columns = new Set(db.prepare('SELECT name FROM pragma_table_info(?)').all(table).map((row) => String(row.name)));
      if (columns.size === 0) return [];
      for (const row of list) {
        const names = Object.keys(row).filter((name) => columns.has(name));
        db.prepare(`INSERT OR REPLACE INTO "${table}" (${names.map((name) => `"${name}"`).join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(...names.map((name) => row[name] as SQLInputValue));
      }
      return [table];
    });
  }

  function fill(store: Store, rows: KeptRows): void {
    for (const table of fillIn(store.db, rows)) store.tables.add(table);
  }

  function renew(store: Store): void {
    const rows = dumpOf(store);
    store.db.close();
    store.db = memory(opened++);
    store.statements.clear();
    fill(store, rows);
  }

  function statementIn(store: Store, sql: string): StatementSync {
    const known = store.statements.get(sql);
    if (known !== undefined) return known;
    let statement: StatementSync;
    try {
      statement = store.db.prepare(sql);
    } catch {
      renew(store);
      statement = store.db.prepare(sql);
    }
    store.statements.set(sql, statement);
    return statement;
  }

  const holdsWord = (texts: readonly string[], words: ReadonlySet<string>): boolean => texts.some((text) => [...words].some((word) => text.length > word.length && text.includes(word)));

  function named(params: readonly unknown[]): { store: Store | null; whole: boolean } | null {
    if (stores.size === 0 && ended.names.size === 0) return null;
    const texts = textsIn(params);
    for (const store of stores.values()) if (texts.some((text) => store.names.has(text))) return { store, whole: true };
    if (texts.some((text) => ended.names.has(text))) return { store: null, whole: true };
    for (const store of stores.values()) if (holdsWord(texts, store.words)) return { store, whole: false };
    return holdsWord(texts, ended.words) ? { store: null, whole: false } : null;
  }

  const using = ({ tables }: Statement): Store[] => [...stores.values()].filter((store) => tables.some((table) => store.tables.has(table)));

  function write(statement: Statement, params: SQLInputValue[], store: Store): ReturnType<StatementSync['run']> {
    const result = statementIn(store, statement.sql).run(...params);
    if (statement.adds) for (const table of statement.tables.slice(0, 1)) store.tables.add(table);
    if (Number(result.changes) > 0) changed(store.key);
    return result;
  }

  function route<T>(statement: Statement, params: SQLInputValue[], joined: boolean, call: { file(): T; memory(store: Store): T; join(file: T, own: T[]): T; none: T }): T {
    const found = named(params);
    if (found !== null && (found.whole || !statement.reads)) {
      if (found.store === null) return call.none;
      const result = call.memory(found.store);
      if (statement.adds) for (const table of statement.tables.slice(0, 1)) found.store.tables.add(table);
      if (!statement.reads) changed(found.store.key);
      return result;
    }
    if (stores.size === 0 || statement.adds || !joined) return call.file();
    return call.join(call.file(), using(statement).map((store) => call.memory(store)));
  }

  function prepare(sql: string, joined: boolean): StatementSync {
    const own = file.prepare(sql);
    const statement = statementOf(sql);
    const run = (...params: SQLInputValue[]) => {
      const found = named(params);
      if (found !== null && (found.whole || !statement.removes)) return found.store === null ? { changes: 0, lastInsertRowid: 0 } : write(statement, params, found.store);
      const result = own.run(...params);
      if (statement.adds || statement.reads || stores.size === 0) return result;
      const more = using(statement).reduce((sum, store) => sum + Number(write(statement, params, store).changes), 0);
      return more === 0 ? result : { ...result, changes: Number(result.changes) + more };
    };
    const get = (...params: SQLInputValue[]) => route(statement, params, joined, { file: () => own.get(...params), memory: (store) => statementIn(store, sql).get(...params), join: (first, others) => first ?? others.find((row) => row !== undefined), none: undefined });
    const all = (...params: SQLInputValue[]) => route(statement, params, joined, { file: () => own.all(...params), memory: (store) => statementIn(store, sql).all(...params), join: (first, others) => (others.length === 0 ? first : [...first, ...others.flat()]), none: [] });
    return new Proxy(own, {
      get(target, name) {
        if (name === 'run') return run;
        if (name === 'get') return get;
        if (name === 'all') return all;
        const value: unknown = Reflect.get(target, name, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  }

  const routed = (joined: boolean): DatabaseSync =>
    new Proxy(file, {
      get(target, name) {
        if (name === 'prepare') return (sql: string) => prepare(sql, joined);
        const value: unknown = Reflect.get(target, name, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });

  function add(store: Store, names: readonly string[], words: readonly string[]): void {
    for (const name of names) store.names.add(name);
    for (const word of words) store.words.add(word);
  }

  return {
    db: routed(true),
    apart: routed(false),
    open(key, names, words = []) {
      if (stores.has(key)) return;
      const store: Store = { key, db: memory(opened++), names: new Set(), words: new Set(), tables: new Set(), statements: new Map() };
      add(store, names, words);
      stores.set(key, store);
    },
    name(key, names, words = []) {
      const store = stores.get(key);
      if (store !== undefined) add(store, names, words);
    },
    takeForm(key) {
      const store = stores.get(key);
      if (store === undefined) return;
      const names = JSON.stringify([...store.names]);
      const present = formTables.filter(({ table, column }) => file.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get(table, column) !== undefined);
      fill(store, Object.fromEntries(present.map(({ table, column }) => [table, (file.prepare(`SELECT * FROM ${table} WHERE ${column} IN (SELECT value FROM json_each(?))`).all(names) as Row[]).map((row) => ({ ...row }))])));
      for (const { table, column } of present) file.prepare(`DELETE FROM ${table} WHERE ${column} IN (SELECT value FROM json_each(?))`).run(names);
      emptyLog();
      changed(key);
    },
    giveForm(key) {
      const store = stores.get(key);
      if (store === undefined) return;
      const kept = dumpOf(store);
      stores.delete(key);
      store.db.close();
      fillIn(file, Object.fromEntries(formTables.flatMap(({ table }) => (kept[table] === undefined ? [] : [[table, kept[table]]]))));
    },
    end(key) {
      const store = stores.get(key);
      if (store === undefined) return;
      stores.delete(key);
      store.db.close();
      for (const name of store.names) ended.names.add(name);
      for (const word of store.words) ended.words.add(word);
    },
    holds: (name) => [...stores.values()].some((store) => store.names.has(name)),
    dump(key) {
      const store = stores.get(key);
      return store === undefined ? {} : dumpOf(store);
    },
    restore(key, rows) {
      const store = stores.get(key);
      if (store !== undefined) fill(store, rows);
    },
  };
}
