import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';
import type { TranscriptFile } from '@harness/extension-api';
import { keyTerms, queryTerms, type SearchHit, type Snippet } from '@harness/protocol/search';
import { buildSession } from '../transcript/model.ts';
import { readLines, startOf, type FilePoint } from './file-reads.ts';
import { placeHits, sidePathsOf, type SidePaths } from './hits.ts';
import { openIndexFile } from './index-file.ts';
import { findHitRows, findSessions, type SessionMatch } from './query.ts';
import { rankSessions, snippetRows, type Ranked } from './rank.ts';
import { createRowTable } from './row-table.ts';
import { createVocabulary } from './vocabulary.ts';
import { promptRows, type PromptText } from './prompt-rows.ts';
import { snippetOf } from './snippets.ts';
import { copiedLines, createModelCache, takeNext } from './worker-parts.ts';
import { linesRows, nameRows, noNames, withNames, type IndexRow, type NameState } from './rows.ts';
import type { FromWorker, SessionReads, ToWorker, WorkerData } from './search-index.ts';
import { entries } from '../transcript/chunks.ts';

type FileState = FilePoint & { id: number; path: string; session: string; names: NameState | null };
type FileRead = { point: FilePoint; rows: IndexRow[]; names: NameState | null };

const { dataDir, claudeFolder, compactMs, sentPrompts, madeNames } = workerData as WorkerData;
const sent = new Set(sentPrompts);
const compactShare = 0.05;
const made = new Map(Object.entries(madeNames ?? {}));
const startNames = (session: string): NameState => (made.has(session) ? { ...noNames, made: made.get(session) ?? null } : noNames);
const projects = path.join(claudeFolder, 'projects');
const indexFile = path.join(dataDir, 'search-index.db');

function statements(on: DatabaseSync) {
  return {
    insert: on.prepare('INSERT INTO search (session, uuid, block, kind, text) VALUES (?, ?, ?, ?, ?)'),
    key: on.prepare('INSERT INTO keys (row, file, uuid) VALUES (?, ?, ?)'),
    keyed: on.prepare('SELECT 1 FROM keys WHERE file = ? AND uuid = ?'),
    addFile: on.prepare('INSERT INTO files (path, session, size, mtime, read_to, tail, names) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id'),
    setFile: on.prepare('UPDATE files SET size = ?, mtime = ?, read_to = ?, tail = ?, names = ? WHERE id = ?'),
    setNames: on.prepare('UPDATE files SET names = ? WHERE id = ?'),
    dropRows: on.prepare('DELETE FROM search WHERE rowid IN (SELECT row FROM keys WHERE file = ?)'),
    dropKeys: on.prepare('DELETE FROM keys WHERE file = ?'),
    dropNames: on.prepare('DELETE FROM search WHERE rowid IN (SELECT row FROM keys WHERE file = ? AND uuid IS NULL)'),
    dropNameKeys: on.prepare('DELETE FROM keys WHERE file = ? AND uuid IS NULL'),
    dropFile: on.prepare('DELETE FROM files WHERE id = ?'),
    markBuilt: on.prepare('INSERT INTO sessions (id) VALUES (?)'),
    dropSession: on.prepare('DELETE FROM sessions WHERE id = ?'),
    sides: on.prepare('SELECT main, subagents FROM sides WHERE path = ? AND stamp = ?'),
    setSides: on.prepare('INSERT INTO sides (path, stamp, main, subagents) VALUES (?, ?, ?, ?) ON CONFLICT (path) DO UPDATE SET stamp = excluded.stamp, main = excluded.main, subagents = excluded.subagents'),
    dropSides: on.prepare('DELETE FROM sides WHERE path = ?'),
  };
}

const builtSessions = (on: DatabaseSync): Set<string> => new Set(on.prepare('SELECT id FROM sessions').all().map((row) => String(row.id)));

function fileStates(on: DatabaseSync): Map<string, FileState> {
  const rows = on.prepare('SELECT id, path, session, size, mtime, read_to, tail, names FROM files').all();
  return new Map(
    rows.map((row): [string, FileState] => [
      String(row.path),
      {
        id: Number(row.id),
        path: String(row.path),
        session: String(row.session),
        size: Number(row.size),
        mtime: Number(row.mtime),
        readTo: Number(row.read_to),
        tail: String(row.tail),
        names: row.names === null ? null : (JSON.parse(String(row.names)) as NameState),
      },
    ]),
  );
}

fs.mkdirSync(dataDir, { recursive: true });
let db = openIndexFile(indexFile);
let sql = statements(db);
let built = builtSessions(db);
let files = fileStates(db);
const pending = new Map<string, TranscriptFile>();
const rowTable = createRowTable();
const vocabulary = createVocabulary();
let draining = false;
let closing = false;
let generation = 0;
let compactTimer: NodeJS.Timeout | undefined;
let leftBytes = 0;

const post = (message: FromWorker): void => parentPort?.postMessage(message);

const next = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

function transaction<T>(work: () => T): T {
  db.exec('BEGIN');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

const havePrompts = (rows: readonly IndexRow[]): boolean => rows.some((row) => row.kind === 'prompt');

function guarded(file: string, work: () => void): void {
  try {
    work();
  } catch (error) {
    post({ type: 'skipped', file, error: String(error) });
  }
}

function addRows(file: FileState, rows: readonly IndexRow[]): number {
  const skip = new Map<string, boolean>();
  let added = 0;
  for (const row of rows) {
    if (row.uuid !== null) {
      if (!skip.has(row.uuid)) skip.set(row.uuid, sql.keyed.get(file.id, row.uuid) !== undefined);
      if (skip.get(row.uuid) === true) continue;
    }
    const { lastInsertRowid } = sql.insert.run(file.session, row.uuid, row.block, row.kind, row.text);
    sql.key.run(lastInsertRowid, file.id, row.uuid);
    rowTable.put(Number(lastInsertRowid), file.session, row.kind);
    vocabulary.add(row.kind, row.text);
    added++;
  }
  return added;
}

function readFrom(file: string, from: number, names: NameState | null): FileRead {
  const rows: IndexRow[] = [];
  let state = names;
  const point = readLines(
    file,
    from,
    (read) => {
      for (const row of linesRows(read.lines, names === null)) rows.push(row);
      if (state !== null) state = withNames(state, read);
    },
    sent,
  );
  return { point, rows, names: state };
}

function addFile(file: string, session: string, read: FileRead): { state: FileState; added: number } {
  const { point, names } = read;
  const row = sql.addFile.get(file, session, point.size, point.mtime, point.readTo, point.tail, names === null ? null : JSON.stringify(names));
  const state: FileState = { ...point, id: Number(row?.id), path: file, session, names };
  return { state, added: addRows(state, names === null ? read.rows : [...nameRows(names), ...read.rows]) };
}

function subagentFiles(transcript: string, session: string): string[] {
  const folder = path.join(path.dirname(transcript), session, 'subagents');
  try {
    return fs
      .readdirSync(folder)
      .filter((name) => /^agent-.+\.jsonl$/.test(name))
      .sort()
      .map((name) => path.join(folder, name));
  } catch {
    return [];
  }
}

function addSession(session: string, transcript: string): void {
  const main = readFrom(transcript, 0, startNames(session));
  const subagents = subagentFiles(transcript, session).map((file) => ({ file, read: readFrom(file, 0, null) }));
  const added = transaction(() => {
    const states = [addFile(transcript, session, main).state, ...subagents.map((subagent) => addFile(subagent.file, session, subagent.read).state)];
    sql.markBuilt.run(session);
    return states;
  });
  for (const state of added) files.set(state.path, state);
  built.add(session);
  post({ type: 'changed', sessions: [session], prompts: true });
}

function addNew(file: string, session: string, transcript: boolean): void {
  const read = readFrom(file, 0, transcript ? startNames(session) : null);
  const { state, added } = transaction(() => addFile(file, session, read));
  files.set(state.path, state);
  if (added > 0) post({ type: 'changed', sessions: [session], prompts: havePrompts(read.rows) });
}

const indexBytes = (): number => ['', '-wal'].reduce((sum, suffix) => sum + (fs.statSync(`${indexFile}${suffix}`, { throwIfNoEntry: false })?.size ?? 0), 0);

function compact(): void {
  const before = indexBytes();
  db.exec("INSERT INTO search (search) VALUES ('optimize')");
  db.exec('VACUUM');
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  post({ type: 'compacted', before, after: indexBytes() });
}

function compactLater(): void {
  clearTimeout(compactTimer);
  compactTimer = setTimeout(() => {
    compactTimer = undefined;
    leftBytes = 0;
    guarded(indexFile, compact);
  }, compactMs);
}

const sumOf = (list: Iterable<FileState>): number => [...list].reduce((sum, file) => sum + file.size, 0);

const muchLeft = (): boolean => leftBytes >= sumOf(files.values()) * compactShare;

function drop(state: FileState): void {
  const transcript = state.names !== null;
  const own = path.join(path.dirname(state.path), state.session) + path.sep;
  const gone = transcript ? [...files.values()].filter((item) => item.session === state.session && (item === state || item.path.startsWith(own))) : [state];
  const ends = transcript && ![...files.values()].some((item) => item.session === state.session && !gone.includes(item));
  transaction(() => {
    for (const item of gone) {
      sql.dropRows.run(item.id);
      sql.dropKeys.run(item.id);
      sql.dropFile.run(item.id);
      sql.dropSides.run(item.path);
    }
    if (ends) sql.dropSession.run(state.session);
  });
  for (const item of gone) files.delete(item.path);
  if (ends) built.delete(state.session);
  post({ type: 'changed', sessions: [state.session], prompts: true });
  leftBytes += sumOf(gone);
  if (muchLeft()) compactLater();
}

const sameNames = (a: NameState, b: NameState): boolean => JSON.stringify(nameRows(a)) === JSON.stringify(nameRows(b));

function update(state: FileState): void {
  const from = startOf(state.path, state);
  if (from === 'same') return;
  if (from === 'gone') {
    drop(state);
    return;
  }
  const again = from === 0 && state.readTo > 0;
  const read = readFrom(state.path, from, state.names !== null && again ? startNames(state.session) : state.names);
  const renamed = state.names !== null && read.names !== null && (again || !sameNames(state.names, read.names));
  const added = transaction(() => {
    if (again) {
      sql.dropRows.run(state.id);
      sql.dropKeys.run(state.id);
    } else if (renamed) {
      sql.dropNames.run(state.id);
      sql.dropNameKeys.run(state.id);
    }
    if (renamed) addRows(state, nameRows(read.names ?? noNames));
    const { point } = read;
    sql.setFile.run(point.size, point.mtime, point.readTo, point.tail, read.names === null ? null : JSON.stringify(read.names), state.id);
    return addRows(state, read.rows);
  });
  Object.assign(state, read.point, { names: read.names });
  if (again || renamed || added > 0) post({ type: 'changed', sessions: [state.session], prompts: again || havePrompts(read.rows) });
}

function setMade(session: string, name: string): void {
  made.set(session, name);
  const state = [...files.values()].find((item) => item.session === session && item.names !== null);
  if (state?.names == null || state.names.made === name) return;
  const names: NameState = { ...state.names, made: name };
  transaction(() => {
    sql.dropNames.run(state.id);
    sql.dropNameKeys.run(state.id);
    addRows(state, nameRows(names));
    sql.setNames.run(JSON.stringify(names), state.id);
  });
  state.names = names;
  post({ type: 'changed', sessions: [session], prompts: false });
}

const transcriptPathOf = (file: TranscriptFile): string => (file.kind === 'transcript' ? file.path : path.join(projects, file.projectFolder, `${file.sessionId}.jsonl`));

function refresh(file: TranscriptFile): void {
  const state = files.get(file.path);
  const transcript = transcriptPathOf(file);
  if (state !== undefined) update(state);
  else if (built.has(file.sessionId)) {
    if (fs.existsSync(file.path)) addNew(file.path, file.sessionId, file.kind === 'transcript');
  } else if (fs.existsSync(transcript)) addSession(file.sessionId, transcript);
}

async function drain(): Promise<void> {
  while (pending.size > 0) {
    await next();
    if (closing) return;
    for (const [key, file] of pending) {
      pending.delete(key);
      guarded(file.path, () => refresh(file));
      break;
    }
  }
  draining = false;
}

function request(file: TranscriptFile): void {
  pending.set(file.path, file);
  if (draining) return;
  draining = true;
  void drain();
}

const stopped = (run: number): boolean => closing || run !== generation;

async function catchUp(run: number): Promise<void> {
  for (const state of [...files.values()]) {
    if (stopped(run)) return;
    if (files.get(state.path) !== state) continue;
    guarded(state.path, () => update(state));
    await next();
  }
  for (const transcript of [...files.values()].filter((state) => state.names !== null)) {
    for (const file of subagentFiles(transcript.path, transcript.session)) {
      if (stopped(run)) return;
      if (files.has(file) || !built.has(transcript.session)) continue;
      guarded(file, () => addNew(file, transcript.session, false));
      await next();
    }
  }
}

const readModel = (file: string, key: string) => {
  const read = JSON.parse(key) as SessionReads;
  return buildSession(file, { sentPrompts: new Set(read.sentPrompts), olderFiles: read.olderFiles, ...(read.rewindPoint === undefined ? {} : { rewindPoint: read.rewindPoint }) });
};

const keyOf = (read: SessionReads | undefined): string => JSON.stringify(read ?? { sentPrompts: [], olderFiles: [] });

const models = createModelCache(readModel);
const modelOf = (file: string, read: SessionReads | undefined) => models(file, keyOf(read));
const sidePaths = createModelCache(keptSidePaths, Infinity);
const copies = createModelCache((file) => copiedLines(file), Infinity);

function keptSidePaths(file: string, key: string): SidePaths {
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  const stamp = createHash('sha1').update(`${stat?.size}:${stat?.mtimeMs}:${key}`).digest('base64');
  const kept = sql.sides.get(file, stamp);
  if (kept !== undefined) return { main: new Set(JSON.parse(String(kept.main)) as string[]), inSubagents: new Set(JSON.parse(String(kept.subagents)) as string[]) };
  const read = sidePathsOf(readModel(file, key));
  sql.setSides.run(file, stamp, JSON.stringify([...read.main]), JSON.stringify([...read.inSubagents]));
  return read;
}

let unwarmed: string[] = [];

function warmNext(): void {
  const sessions = unwarmed.splice(0, 25);
  if (sessions.length > 0) post({ type: 'wants-reads', sessions });
}

async function warm(run: number, reads: Record<string, SessionReads>): Promise<void> {
  for (const [session, read] of Object.entries(reads)) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (stopped(run)) return;
    const file = transcriptOf(session);
    if (file !== undefined) guarded(file, () => sidePaths(file, keyOf(read)));
  }
  warmNext();
}

function snippets(sessions: readonly string[], query: Extract<ToWorker, { type: 'snippets' }>['query'], reads: Record<string, SessionReads>): Record<string, Snippet[]> {
  const terms = keyTerms(queryTerms(query.main).include);
  const typos = query.typos === false ? [] : terms.flatMap((term) => (term.quoted ? [] : vocabulary.nearWords(term.text, term.stem)));
  const result: Record<string, Snippet[]> = {};
  for (const [session, rows] of Map.groupBy(snippetRows(db, rowTable, sessions, query, 2, typos), (row) => row.session)) {
    const file = rows.some((row) => row.uuid !== null) ? transcriptOf(session) : undefined;
    const side = file === undefined ? null : sidePaths(file, keyOf(reads[session]));
    result[session] = rows.map((row) => {
      const sidePath = side !== null && row.uuid !== null && (row.kind === 'subagent' ? side.inSubagents : side.main).has(row.uuid);
      const target = side !== null && !sidePath && (row.kind === 'prompt' || row.kind === 'reply') ? row.uuid : null;
      return { kind: row.kind, ...snippetOf(row.text, [...terms.map((term) => term.text), ...typos], terms.flatMap((term) => (term.stem === null ? [] : [term.stem]))), sidePath, ...(target === null ? {} : { uuid: target }) };
    });
  }
  return result;
}

function copiedOnly(sessions: readonly string[], query: Extract<ToWorker, { type: 'copied-only' }>['query']): string[] {
  return sessions.filter((session) => {
    const rows = findHitRows(db, session, { ...query, forms: true });
    const file = rows.length === 0 ? undefined : transcriptOf(session);
    if (file === undefined || rows.some((row) => row.kind === 'subagent')) return false;
    const copied = copies(file);
    return rows.every((row) => copied.has(row.uuid));
  });
}

function answer(request: Ask): SessionMatch[] | SearchHit[] | Record<string, Snippet[]> | string[] | Ranked | PromptText[] {
  if (request.type === 'prompts') return promptRows(db, request.sessions);
  if (request.type === 'rank') return rankSessions(db, rowTable, request.query, vocabulary);
  if (request.type === 'copied-only') return copiedOnly(request.sessions, request.query);
  if (request.type === 'snippets') return snippets(request.sessions, request.query, request.reads);
  if (request.type === 'search') return findSessions(db, request.query);
  const older = request.read.olderFiles.map((file) => path.basename(file, '.jsonl'));
  const rows = [request.session, ...older].flatMap((session) => findHitRows(db, session, request.query));
  const file = rows.length === 0 ? undefined : transcriptOf(request.session);
  return file === undefined ? [] : placeHits(modelOf(file, request.read), rows);
}

const foundAt = new Map<string, string>();

function transcriptOf(session: string): string | undefined {
  const known = foundAt.get(session);
  if (known !== undefined && fs.existsSync(known)) return known;
  const file = findTranscript(session);
  if (file === undefined) foundAt.delete(session);
  else foundAt.set(session, file);
  return file;
}

function findTranscript(session: string): string | undefined {
  const projects = path.join(claudeFolder, 'projects');
  return entries(projects)
    .filter((project) => project.isDirectory())
    .map((project) => path.join(projects, project.name, `${session}.jsonl`))
    .find((file) => fs.existsSync(file));
}

function transcripts(): Array<{ session: string; file: string; mtime: number }> {
  return entries(projects)
    .filter((project) => project.isDirectory())
    .flatMap((project) =>
      entries(path.join(projects, project.name))
        .filter((entry) => entry.isFile() && entry.name.endsWith('.jsonl'))
        .map((entry) => {
          const file = path.join(projects, project.name, entry.name);
          return { session: path.basename(entry.name, '.jsonl'), file, mtime: fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0 };
        }),
    )
    .sort((a, b) => b.mtime - a.mtime);
}

async function start(run: number): Promise<void> {
  await catchUp(run);
  if (stopped(run)) return;
  const list = transcripts();
  const todo = list.filter((file) => !built.has(file.session));
  let done = list.length - todo.length;
  const report = (building: boolean): void => post({ type: 'progress', progress: { building, done, total: list.length } });
  report(true);
  for (const file of todo) {
    if (stopped(run)) return;
    if (!built.has(file.session)) guarded(file.file, () => addSession(file.session, file.file));
    done++;
    report(true);
    await next();
  }
  if (stopped(run)) return;
  guarded(indexFile, () => db.exec('PRAGMA wal_checkpoint(TRUNCATE)'));
  guarded(indexFile, () => rowTable.fill(db));
  guarded(indexFile, () => vocabulary.fill(db));
  report(false);
  for (const { session, file } of list) if (!foundAt.has(session)) foundAt.set(session, file);
  unwarmed = list.map((file) => file.session);
  warmNext();
}

function rebuild(): void {
  generation++;
  clearTimeout(compactTimer);
  const old = [...built];
  db.close();
  guarded(indexFile, () => {
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(`${indexFile}${suffix}`, { force: true });
  });
  db = openIndexFile(indexFile);
  rowTable.reset();
  vocabulary.reset();
  sql = statements(db);
  built = builtSessions(db);
  files = fileStates(db);
  if (old.length > 0) post({ type: 'changed', sessions: old, prompts: true });
  void start(generation);
}

function close(): void {
  closing = true;
  clearTimeout(compactTimer);
  db.close();
  parentPort?.close();
}

parentPort?.on('message', (message: ToWorker) => {
  if (message.type === 'close') close();
  else if (message.type === 'refresh') {
    for (const uuid of message.sent) sent.add(uuid);
    request(message.file);
  }
  else if (message.type === 'rebuild') rebuild();
  else if (message.type === 'reads') void warm(generation, message.reads);
  else if (message.type === 'made-name') guarded(indexFile, () => setMade(message.session, message.name));
  else {
    asks.push(message);
    if (compactTimer !== undefined) compactLater();
    if (asks.length === 1) setImmediate(nextAsk);
  }
});

type Ask = Extract<ToWorker, { type: 'search' | 'rank' | 'search-session' | 'snippets' | 'copied-only' | 'prompts' }>;
const asks: Ask[] = [];

function nextAsk(): void {
  const { next, dropped } = takeNext(asks);
  for (const old of dropped) post({ type: 'result', id: old.id, result: old.type === 'snippets' ? {} : old.type === 'rank' ? null : [] });
  if (next !== undefined) {
    try {
      post({ type: 'result', id: next.id, result: answer(next) });
    } catch (error) {
      post({ type: 'failed', id: next.id, error: String(error) });
    }
  }
  if (asks.length > 0) setImmediate(nextAsk);
}

for (const [session, name] of made) guarded(indexFile, () => setMade(session, name));
void start(generation);
