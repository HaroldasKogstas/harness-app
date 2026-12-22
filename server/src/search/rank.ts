import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { formSpans, keyTerms, queryTerms, searchKinds, startsWord, type SearchKind, type SearchQuery } from '@harness/protocol/search';
import { formMatch, type FormTerm } from './query.ts';
import { noTurn, type RowTable } from './row-table.ts';
import { placeValues, relevanceOf, shortTerm } from './score.ts';
import type { Vocabulary } from './vocabulary.ts';

export type KindCounts = Partial<Record<SearchKind, number>>;

export type WordFit = 'word' | 'start' | 'inside';

export type TermCounts = { rows: KindCounts; typed: KindCounts; typo: KindCounts; fit: WordFit | null };

export type RankedMatch = { session: string; hits: number; rows: number; prompts: number; terms: Array<TermCounts | null>; phrase: KindCounts; close: KindCounts; blocks: KindCounts; turns: number; talk: number; spread: number };

export type RankedTerm = { text: string; stem: string | null; box: 'main' | 'name'; optional: boolean; sessions: number; typos: string[]; common: boolean };

export type Ranked = { terms: RankedTerm[]; phrase: string | null; sessions: number; meanRows: number; matches: RankedMatch[]; near: RankedMatch[] };

type Params = Record<string, SQLInputValue>;

const rowsTtlMs = 60_000;
const measured = { matches: 150, short: 3000, near: 50, samples: 3, chars: 20_000 };
const closeGap = 12;
const commonShare = 0.9;
const talkKinds = new Set(['prompt', 'reply', 'thinking'].map((kind) => searchKinds.indexOf(kind as SearchKind)));
let rowsCache: { db: DatabaseSync; at: number; rows: Map<string, number>; mean: number } | null = null;

function sessionRows(db: DatabaseSync): { rows: Map<string, number>; mean: number } {
  if (rowsCache !== null && rowsCache.db === db && Date.now() - rowsCache.at < rowsTtlMs) return rowsCache;
  const rows = new Map<string, number>();
  for (const row of db.prepare('SELECT f.session AS session, count(*) AS n FROM keys k JOIN files f ON f.id = k.file GROUP BY f.session').all()) rows.set(String(row.session), Number(row.n));
  const mean = rows.size === 0 ? 1 : [...rows.values()].reduce((sum, n) => sum + n, 0) / rows.size;
  rowsCache = { db, at: Date.now(), rows, mean };
  return rowsCache;
}

export function nearNeed(optional: number): number {
  if (optional < 2) return optional + 1;
  return optional === 2 ? 1 : Math.floor(optional / 2) + 1;
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function wordFitOf(text: string, term: { text: string; stem: string | null; typos?: readonly string[] }): WordFit | null {
  if (!/^[\p{L}\p{N}]/u.test(term.text) || !/[\p{L}\p{N}]$/u.test(term.text)) return 'word';
  let best: WordFit | null = null;
  const forms = [{ form: term.text, whole: true }, ...(term.stem === null ? [] : [{ form: term.stem, whole: false }]), ...(term.typos ?? []).map((form) => ({ form, whole: true }))];
  for (const { form, whole } of forms) {
    const pattern = new RegExp(escaped(form), 'giu');
    for (let found = pattern.exec(text); found !== null; found = pattern.exec(text)) {
      if (!whole && !startsWord(text, found.index)) {
        pattern.lastIndex = found.index + 1;
        continue;
      }
      const before = text[found.index - 1] ?? ' ';
      const after = text.slice(found.index + found[0].length, found.index + found[0].length + 64);
      const starts = !/[\p{L}\p{N}]/u.test(before);
      const ends = whole ? !/^[\p{L}\p{N}]/u.test(after) : /^\p{L}*(?![\p{L}\p{N}])/u.test(after);
      const fit: WordFit = starts && ends ? 'word' : starts ? 'start' : 'inside';
      if (fit === 'word') return fit;
      if (best === null || (fit === 'start' && best === 'inside')) best = fit;
      pattern.lastIndex = found.index + 1;
    }
  }
  return best;
}

const typedOnly = (text: string): FormTerm => ({ text, stem: null });

const phraseOf = (text: string): string => `"${text.replaceAll('"', '""')}"`;

function rowsOf(db: DatabaseSync, where: (params: Params) => string): number[] {
  const params: Params = {};
  const statement = db.prepare(`SELECT rowid AS row FROM search WHERE ${where(params)}`);
  statement.setAllowUnknownNamedParameters(true);
  return statement.all(params).map((row) => Number(row.row));
}

const matchesKept = 8;
let matchCache: { db: DatabaseSync; version: number; rows: Map<string, number[]> } | null = null;

function matchedRows(db: DatabaseSync, term: FormTerm): readonly number[] {
  const version = Number(db.prepare('SELECT total_changes() AS version').get()?.version);
  if (matchCache === null || matchCache.db !== db || matchCache.version !== version) matchCache = { db, version, rows: new Map() };
  const key = JSON.stringify([term.text, term.stem]);
  const rows = matchCache.rows.get(key) ?? rowsOf(db, (params) => formMatch(term, 't', params));
  matchCache.rows.delete(key);
  matchCache.rows.set(key, rows);
  for (const old of matchCache.rows.keys()) if (matchCache.rows.size > matchesKept) matchCache.rows.delete(old);
  return rows;
}

const anyOf = (db: DatabaseSync, texts: readonly string[]): number[] =>
  rowsOf(db, (params) => {
    params.t = texts.map(phraseOf).join(' OR ');
    return 'search MATCH $t';
  });

type Acc = { match: RankedMatch; turns: Map<number, number>; talk: Map<number, number>; samples: Array<Array<{ row: number; place: number }>> };

function keepSample(samples: Array<{ row: number; place: number }>, row: number, place: number): void {
  if (samples.length < measured.samples) samples.push({ row, place });
  else {
    const worst = samples.reduce((low, item, index) => ((samples[low]?.place ?? Infinity) <= item.place ? low : index), 0);
    if ((samples[worst]?.place ?? Infinity) < place) samples[worst] = { row, place };
  }
}

const countKind = (counts: KindCounts, kind: SearchKind): void => {
  counts[kind] = (counts[kind] ?? 0) + 1;
};

export function rankSessions(db: DatabaseSync, table: RowTable, query: SearchQuery, vocabulary?: Vocabulary): Ranked {
  table.fill(db);
  const typos = query.typos !== false && vocabulary !== undefined;
  if (typos) vocabulary.fill(db);
  const main = queryTerms(query.main);
  const name = queryTerms(query.name);
  const nearOf = (term: { text: string; stem: string | null; quoted: boolean }): string[] => (typos && !term.quoted ? vocabulary.nearWords(term.text, term.stem) : []);
  const terms: RankedTerm[] = [
    ...keyTerms(main.include).map((term) => ({ text: term.text, stem: term.stem, box: 'main' as const, optional: !term.quoted, sessions: 0, typos: nearOf(term), common: false })),
    ...keyTerms(name.include).map((term) => ({ text: term.text, stem: term.stem, box: 'name' as const, optional: false, sessions: 0, typos: nearOf(term), common: false })),
  ];
  const mainKinds = new Set(query.scope.map((kind) => searchKinds.indexOf(kind)));
  const nameKinds = new Set([searchKinds.indexOf('name')]);
  const known = new Set(db.prepare('SELECT id FROM sessions').all().map((row) => String(row.id)));
  const { rows: rowsOfSession, mean } = sessionRows(db);
  const inScope = (rows: readonly number[], kinds: ReadonlySet<number>): number[] => {
    table.ensure(db, rows);
    return rows.filter((row) => table.session(row) >= 0 && kinds.has(table.kind(row)));
  };
  const excluded = new Set<string>();
  for (const [text, kinds] of [...main.exclude.map((text) => [text, mainKinds] as const), ...name.exclude.map((text) => [text, nameKinds] as const)]) {
    for (const row of inScope(matchedRows(db, typedOnly(text)), kinds)) excluded.add(table.sessionId(table.session(row)));
  }
  const phraseTerms = main.include.map((term) => term.text);
  const phrase = phraseTerms.length >= 2 ? phraseTerms.join(' ') : null;
  const blank = (session: string, index: number): RankedMatch => ({ session, hits: 0, rows: rowsOfSession.get(session) ?? 0, prompts: index < 0 ? 0 : table.prompts(index), terms: terms.map(() => null), phrase: {}, close: {}, blocks: {}, turns: 0, talk: 0, spread: 0 });
  if (terms.length === 0) {
    const matches = [...known].filter((session) => !excluded.has(session)).map((session) => blank(session, -1));
    return { terms, phrase, sessions: known.size, meanRows: mean, matches, near: [] };
  }
  const found = new Map<number, Acc>();
  const termRows: Array<Set<number>> = [];
  const typoRows: Array<Set<number>> = [];
  for (const term of terms) {
    const kinds = term.box === 'main' ? mainKinds : nameKinds;
    const own = inScope(matchedRows(db, term), kinds);
    const ownSet = new Set(own);
    const near = term.typos.length === 0 ? [] : inScope(anyOf(db, term.typos), kinds).filter((row) => !ownSet.has(row));
    termRows.push(new Set([...own, ...near]));
    typoRows.push(new Set(near));
  }
  const mainSeen = new Set<number>();
  terms.forEach((term, index) => {
    const typed = term.stem === null ? null : new Set(matchedRows(db, typedOnly(term.text)));
    const typo = typoRows[index] ?? new Set<number>();
    for (const row of termRows[index] ?? []) {
      const sessionIndex = table.session(row);
      let acc = found.get(sessionIndex);
      if (acc === undefined) {
        const session = table.sessionId(sessionIndex);
        if (!known.has(session) || excluded.has(session)) continue;
        acc = { match: blank(session, sessionIndex), turns: new Map(), talk: new Map(), samples: terms.map(() => []) };
        found.set(sessionIndex, acc);
      }
      const counts = acc.match.terms[index] ?? { rows: {}, typed: {}, typo: {}, fit: null };
      acc.match.terms[index] = counts;
      const kindIndex = table.kind(row);
      const kind = searchKinds[kindIndex] ?? 'tool-output';
      countKind(counts.rows, kind);
      if (typo.has(row)) countKind(counts.typo, kind);
      else if (typed === null || typed.has(row)) countKind(counts.typed, kind);
      keepSample(acc.samples[index] ?? [], row, placeValues[kind] - (typo.has(row) ? 0.01 : 0));
      if (term.box === 'main' && !mainSeen.has(row)) {
        mainSeen.add(row);
        acc.match.hits++;
      }
      const turn = table.turn(row);
      if (turn !== noTurn && index < 31) {
        acc.turns.set(turn, (acc.turns.get(turn) ?? 0) | (2 ** index));
        if (talkKinds.has(kindIndex)) acc.talk.set(turn, (acc.talk.get(turn) ?? 0) | (2 ** index));
      }
    }
  });
  terms.forEach((term, index) => {
    term.sessions = [...found.values()].filter((acc) => acc.match.terms[index] !== null).length;
    term.common = term.sessions > known.size * commonShare;
  });
  if (terms.every((term) => term.common)) for (const term of terms) term.common = false;
  const sig = terms.flatMap((term, index) => (term.common || index >= 31 ? [] : [index]));
  const sigMask = sig.reduce((mask, index) => mask | (2 ** index), 0);
  const need = nearNeed(terms.filter((term) => term.optional).length);
  const matches: Acc[] = [];
  const near: Acc[] = [];
  for (const acc of found.values()) {
    const { match } = acc;
    const has = (index: number): boolean => match.terms[index] !== null;
    for (const mask of acc.turns.values()) if ((mask & sigMask) !== 0) match.spread++;
    if (terms.every((_, index) => has(index))) {
      matches.push(acc);
      if (sig.length >= 2) {
        for (const mask of acc.turns.values()) if ((mask & sigMask) === sigMask) match.turns++;
        for (const mask of acc.talk.values()) if ((mask & sigMask) === sigMask) match.talk++;
      }
    } else if (terms.every((term, index) => term.optional || has(index)) && terms.filter((term, index) => term.optional && has(index)).length >= need) near.push(acc);
  }
  const full = new Set(matches.map((acc) => acc.match));
  const together = (rows: Iterable<number>, into: (match: RankedMatch) => KindCounts): void => {
    for (const row of rows) {
      const acc = found.get(table.session(row));
      if (acc === undefined || !full.has(acc.match)) continue;
      countKind(into(acc.match), searchKinds[table.kind(row)] ?? 'tool-output');
    }
  };
  if (sig.length >= 2 && matches.length > 0) {
    const sets = sig.map((index) => termRows[index] ?? new Set<number>()).sort((a, b) => a.size - b.size);
    together(
      [...(sets[0] ?? [])].filter((row) => sets.every((set) => set.has(row))),
      (match) => match.blocks,
    );
    const close = sig.filter((index) => terms[index]?.box === 'main' && [...(terms[index]?.stem ?? terms[index]?.text ?? '')].length >= 3);
    if (close.length >= 2) {
      const rows = rowsOf(db, (params) => {
        params.t = `NEAR(${close.map((index) => phraseOf(terms[index]?.stem ?? terms[index]?.text ?? '')).join(' ')}, ${closeGap * (close.length - 1)})`;
        return 'search MATCH $t';
      });
      together(inScope(rows, mainKinds), (match) => match.close);
    }
  }
  if (phrase !== null && matches.length > 0) together(inScope(matchedRows(db, typedOnly(phrase)), mainKinds), (match) => match.phrase);
  const stats = { terms, sessions: known.size, meanRows: mean };
  const best = (list: Acc[], most: number): Acc[] =>
    list
      .map((acc) => ({ acc, relevance: relevanceOf(acc.match, stats) }))
      .sort((a, b) => b.relevance - a.relevance)
      .slice(0, most)
      .map(({ acc }) => acc);
  const short = terms.some((term) => !term.common && [...term.text].length < shortTerm);
  const sampled = [...best(matches, short ? measured.short : measured.matches), ...best(near, measured.near)];
  const wanted = [...new Set(sampled.flatMap((acc) => acc.samples.flatMap((samples) => samples.map((sample) => sample.row))))];
  const texts = new Map<number, string>();
  const read = db.prepare(`SELECT rowid AS row, substr(text, 1, ${measured.chars}) AS text FROM search WHERE rowid IN (SELECT value FROM json_each(?))`);
  for (let at = 0; at < wanted.length; at += 500) for (const row of read.all(JSON.stringify(wanted.slice(at, at + 500)))) texts.set(Number(row.row), String(row.text));
  for (const acc of sampled) {
    terms.forEach((term, index) => {
      const counts = acc.match.terms[index];
      if (counts === null || counts === undefined) return;
      const fits = (acc.samples[index] ?? []).map((sample) => wordFitOf(texts.get(sample.row) ?? '', term));
      counts.fit = fits.includes('word') ? 'word' : fits.includes('start') ? 'start' : fits.includes('inside') ? 'inside' : null;
    });
  }
  return { terms, phrase, sessions: known.size, meanRows: mean, matches: matches.map((acc) => acc.match), near: near.map((acc) => acc.match) };
}

export type SnippetRow = { session: string; uuid: string | null; block: number; kind: SearchKind; text: string };

const nameKind = searchKinds.indexOf('name');
const replyKinds = new Set([searchKinds.indexOf('prompt'), searchKinds.indexOf('reply')]);

const snippetTier = (kind: number): number => (kind === nameKind ? 2 : replyKinds.has(kind) ? 0 : 1);

export function snippetRows(db: DatabaseSync, table: RowTable, sessions: readonly string[], query: SearchQuery, limit = 2, typos: readonly string[] = []): SnippetRow[] {
  const include = keyTerms(queryTerms(query.main).include);
  if (include.length === 0 || sessions.length === 0) return [];
  table.fill(db);
  const wanted = new Set(sessions);
  const kinds = new Set(query.scope.map((kind) => searchKinds.indexOf(kind)));
  const marked = [...include, ...typos.map((text) => ({ text, stem: null }))];
  const held = new Map<number, number>();
  for (const found of [...include.map((term) => matchedRows(db, typedOnly(term.stem ?? term.text))), ...(typos.length === 0 ? [] : [anyOf(db, typos)])]) for (const row of new Set(found)) held.set(row, (held.get(row) ?? 0) + 1);
  table.ensure(db, [...held.keys()]);
  const rows = [...held]
    .filter(([row]) => kinds.has(table.kind(row)) && wanted.has(table.sessionId(table.session(row))))
    .map(([row, terms]) => ({ row, terms, tier: snippetTier(table.kind(row)) }))
    .sort((a, b) => b.terms - a.terms || a.tier - b.tier || a.row - b.row);
  const read = db.prepare('SELECT session, uuid, block, kind, text FROM search WHERE rowid = ?');
  const kept = new Map<string, number>();
  const picked: Array<Record<string, SQLInputValue>> = [];
  for (const { row } of rows) {
    const session = table.sessionId(table.session(row));
    const count = kept.get(session) ?? 0;
    if (count >= Math.max(1, Math.floor(limit))) continue;
    const found = read.get(row);
    if (found === undefined || formSpans(String(found.text), marked).length === 0) continue;
    kept.set(session, count + 1);
    picked.push(found);
  }
  return picked.map((row) => ({ session: String(row.session), uuid: row.uuid === null ? null : String(row.uuid), block: Number(row.block), kind: row.kind as SearchKind, text: String(row.text) }));
}
