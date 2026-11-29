import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { parseQuery, type SearchKind, type SearchQuery } from '@harness/protocol/search';

export type SessionMatch = { session: string; hits: number };
export type HitRow = { uuid: string; block: number; kind: SearchKind };

type Params = Record<string, SQLInputValue>;
type Plan = { sql: string; params: Params; hits: string[] };

function caseForms(term: string): string[] {
  let forms = [''];
  for (const char of term) {
    const variants = /[^\x00-\x7f]/.test(char) ? [...new Set([char, char.toLowerCase(), char.toUpperCase()])].filter((variant) => [...variant].length === 1) : [char];
    forms = forms.flatMap((form) => variants.map((variant) => form + variant));
  }
  return forms;
}

function termMatch(term: string, name: string, params: Params): string {
  if ([...term].length >= 3) {
    params[name] = `"${term.replaceAll('"', '""')}"`;
    return `search MATCH $${name}`;
  }
  const likes = caseForms(term).map((form, index) => {
    params[`${name}_${index}`] = `%${form.replace(/[\\%_]/g, '\\$&')}%`;
    return `text LIKE $${name}_${index} ESCAPE '\\'`;
  });
  return `(${likes.join(' OR ')})`;
}

function plan(query: SearchQuery, session: string | null): Plan {
  const params: Params = session === null ? {} : { session };
  const tables: string[] = [];
  const scope = query.scope
    .map((kind, index) => {
      params[`k${index}`] = kind;
      return `$k${index}`;
    })
    .join(', ');
  const ofSession = session === null ? '' : 'session = $session AND ';
  const rowsWith = (term: string, kinds: string): string => {
    const name = `t${tables.length}`;
    tables.push(`${name} AS MATERIALIZED (SELECT rowid AS row, session FROM search WHERE ${ofSession}${termMatch(term, name, params)} AND kind IN (${kinds}))`);
    return name;
  };
  const main = parseQuery(query.main);
  const name = parseQuery(query.name);
  const hits = main.include.map((term) => rowsWith(term, scope));
  const includes = [...hits, ...name.include.map((term) => rowsWith(term, "'name'"))];
  const excludes = [...main.exclude.map((term) => rowsWith(term, scope)), ...name.exclude.map((term) => rowsWith(term, "'name'"))];
  const matching = [
    session === null ? 'SELECT id FROM sessions' : 'SELECT id FROM sessions WHERE id = $session',
    ...includes.map((table) => `INTERSECT SELECT session FROM ${table}`),
    ...excludes.map((table) => `EXCEPT SELECT session FROM ${table}`),
  ].join(' ');
  return { sql: `WITH ${[...tables, `matching(session) AS (${matching})`].join(', ')}`, params, hits };
}

function run(db: DatabaseSync, sql: string, params: Params): Array<Record<string, SQLInputValue>> {
  const statement = db.prepare(sql);
  statement.setAllowUnknownNamedParameters(true);
  return statement.all(params);
}

export function findSessions(db: DatabaseSync, query: SearchQuery): SessionMatch[] {
  const { sql, params, hits } = plan(query, null);
  const counts =
    hits.length === 0
      ? 'SELECT session, 0 AS hits FROM matching'
      : `SELECT session, count(*) AS hits FROM (${hits.map((table) => `SELECT row, session FROM ${table}`).join(' UNION ')}) WHERE session IN matching GROUP BY session`;
  return run(db, `${sql} ${counts}`, params).map((row) => ({ session: String(row.session), hits: Number(row.hits) }));
}

export function findHitRows(db: DatabaseSync, session: string, query: SearchQuery): HitRow[] {
  const { sql, params, hits } = plan(query, session);
  if (hits.length === 0) return [];
  const rows = `SELECT uuid, block, kind FROM search WHERE rowid IN (${hits.map((table) => `SELECT row FROM ${table}`).join(' UNION ')}) AND uuid IS NOT NULL AND EXISTS (SELECT 1 FROM matching) GROUP BY uuid, block, kind ORDER BY min(rowid)`;
  return run(db, `${sql} ${rows}`, params).map((row) => ({ uuid: String(row.uuid), block: Number(row.block), kind: row.kind as SearchKind }));
}

export type SnippetRow = { session: string; uuid: string | null; block: number; kind: SearchKind; text: string };

export function findSnippetRows(db: DatabaseSync, sessions: readonly string[], query: SearchQuery, limit = 2): SnippetRow[] {
  const { sql, params, hits } = plan(query, null);
  if (hits.length === 0 || sessions.length === 0) return [];
  const names = sessions.map((session, index) => {
    params[`s${index}`] = session;
    return `$s${index}`;
  });
  const rows = `SELECT session, uuid, block, kind, text FROM (SELECT session, uuid, block, kind, text, row_number() OVER (PARTITION BY session ORDER BY rowid) AS n FROM search WHERE rowid IN (${hits.map((table) => `SELECT row FROM ${table} WHERE session IN (${names.join(', ')})`).join(' UNION ')})) WHERE n <= ${Math.max(1, Math.floor(limit))}`;
  return run(db, `${sql} ${rows}`, params).map((row) => ({ session: String(row.session), uuid: row.uuid === null ? null : String(row.uuid), block: Number(row.block), kind: row.kind as SearchKind, text: String(row.text) }));
}
