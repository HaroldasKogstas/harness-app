import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import type { LinesEvent, ListedSession, Origin, SessionLink, SessionList, SessionListEvent, TranscriptEvent, TranscriptReader } from '@harness/extension-api';
import { folderLabel } from '@harness/protocol/launch';
import type { Log } from '@harness/protocol/log';
import { originOfEntrypoint, origins, type ImportedRecord, type StartedBy } from '@harness/protocol/sessions';
import type { AppRecords } from '../app-data/app-records.ts';
import { callEach } from '../listeners.ts';
import type { ProjectRepos } from '../git/project-repos.ts';
import type { SentPrompts } from '../sent-prompts.ts';
import { createTree, emptyFacts, fold, longNameOf, nameOf, namelessOf, type Facts, type Tree } from './facts.ts';
import { placeOf, type Place } from './places.ts';

export type SessionListOptions = {
  claudeFolder: string;
  db: DatabaseSync;
  transcripts: Pick<TranscriptReader, 'subscribe'> & { ready?: Promise<void> };
  device: string;
  sentPrompts?: Pick<SentPrompts, 'of' | 'all'>;
  appRecords?: Pick<AppRecords, 'ready' | 'facts' | 'newestOf' | 'subscribe'>;
  appRecordsWaitMs?: number;
  forkLinks?: (sessionId: string) => { source: string; forkPoint: string | null } | null;
  imports?: { record(sessionId: string): ImportedRecord | null; link(sessionId: string): SessionLink | null };
  startedBy?: (sessionId: string) => StartedBy | null;
  repos?: Pick<ProjectRepos, 'of' | 'seed' | 'subscribe'>;
  moved?: (sessionId: string, folder: string) => void;
  goneMs?: number;
  log?: Log;
};

export type CoreSessionList = SessionList & {
  ready: Promise<void>;
  originKnown(sessionId: string): boolean;
  recordOrigin(sessionId: string, origin: Origin): void;
  olderFiles(sessionId: string): string[];
  relist(sessionId: string): void;
  removing(files: readonly string[]): () => void;
  nameless(sessionId: string): boolean;
  onRepos(listener: (repos: Record<string, string | null>) => void): () => void;
  close(): Promise<void>;
};

export type WorkerJob = ({ type: 'fill'; projects: string } | { type: 'read'; files: string[] }) & { sentPrompts: string[] };

export type FromWorker = { type: 'session'; file: string; facts: Facts; to: number; tree?: Tree } | { type: 'skipped'; file: string; error: string };

const flushMs = 1000;
const appRecordsWaitMs = 3000;
const goneMs = 2000;
const repoWaitMs = 200;
const originNames = new Set<string>(origins);


type Entry = {
  sessionId: string;
  file: string;
  facts: Facts;
  to: number;
  tree: Tree | null;
  waiting: LinesEvent[] | null;
  place: Place | null;
  listed: ListedSession | null;
};

export function openSessionList(options: SessionListOptions): CoreSessionList {
  const { db } = options;
  const projects = path.join(options.claudeFolder, 'projects');
  const prefix = projects + path.sep;
  const entries = new Map<string, Entry>();
  const bySession = new Map<string, Entry[]>();
  const listeners = new Set<(event: SessionListEvent) => void>();
  const reads = new Set<string>();
  const dirty = new Set<string>();
  const places = new Map<string, Place>();
  const gone = new Map<string, boolean>();
  const knownOrigins = new Map<string, { origin: Origin; device: string | null }>();
  const newOrigins = new Set<string>();
  const held = new Map<string, { file: string; listed: ListedSession; relocated: string | null; timer: NodeJS.Timeout }>();
  const dropping = new Set<string>();
  let flushTimer: NodeJS.Timeout | undefined;
  let jobs = Promise.resolve();
  let reading = false;
  let worker: Worker | undefined;
  let closed = false;
  let appKnown = options.appRecords === undefined;
  const selectOrigin = db.prepare('SELECT origin, device FROM session_origins WHERE session_id = ?');
  const insertOrigin = db.prepare('INSERT INTO session_origins (session_id, origin, device) VALUES (?, ?, ?) ON CONFLICT (session_id) DO NOTHING');
  const selectDialogRun = db.prepare('SELECT session_id FROM dialog_runs WHERE session_id = ?');
  const selectFolder = db.prepare('SELECT folder FROM session_folders WHERE session_id = ?');
  const selectMadeName = db.prepare('SELECT name FROM made_names WHERE session_id = ?');
  const upsertRow = db.prepare(
    'INSERT INTO session_list (file, session_id, read_to, data) VALUES (?, ?, ?, ?) ON CONFLICT (file) DO UPDATE SET session_id = excluded.session_id, read_to = excluded.read_to, data = excluded.data',
  );
  const deleteRow = db.prepare('DELETE FROM session_list WHERE file = ?');

  const sentOf = (files: readonly string[]): string[] => files.flatMap((file) => [...(options.sentPrompts?.of(path.basename(file, '.jsonl')) ?? [])]);

  function emit(event: SessionListEvent): void {
    callEach(listeners, [event]);
  }

  function originRecord(entry: Entry): { origin: Origin; device: string | null } {
    let known = knownOrigins.get(entry.sessionId);
    if (known !== undefined) return known;
    const row = selectOrigin.get(entry.sessionId);
    const computed = originOfEntrypoint(entry.facts.entrypoint);
    if (row === undefined) {
      known = { origin: computed, device: options.device };
      newOrigins.add(entry.sessionId);
    } else {
      const stored = String(row.origin);
      known = { origin: originNames.has(stored) ? (stored as Origin) : computed, device: row.device === null ? null : String(row.device) };
    }
    knownOrigins.set(entry.sessionId, known);
    return known;
  }

  function placeFor(folder: string, known: Place | null): Place {
    let place = places.get(folder);
    if (place === undefined) {
      place = known?.folder === folder && !fs.existsSync(folder) ? known : placeOf(folder);
      places.set(folder, place);
    }
    return place;
  }

  function folderGone(folder: string): boolean {
    let result = gone.get(folder);
    if (result === undefined) {
      result = !fs.existsSync(folder);
      gone.set(folder, result);
    }
    return result;
  }

  const sessionOf = (transcriptId: string): string => options.appRecords?.newestOf(transcriptId) ?? transcriptId;

  function linkOf(entry: Entry): SessionLink | null {
    const stored = options.forkLinks?.(entry.sessionId) ?? null;
    if (stored !== null) return { kind: 'fork', source: sessionOf(stored.source), forkPoint: stored.forkPoint };
    const imported = options.imports?.link(entry.sessionId) ?? null;
    if (imported !== null) return imported;
    const app = options.appRecords?.facts(entry.sessionId)?.link ?? null;
    if (app?.kind === 'child') return app;
    const copy = entry.facts.copiedFrom;
    const source = app?.source ?? copy?.sessionId;
    return source === undefined ? null : { kind: 'fork', source: sessionOf(source), forkPoint: copy?.point ?? null };
  }

  function listedOf(entry: Entry): ListedSession | null {
    if (!appKnown || !entry.facts.hasLines || options.appRecords?.newestOf(entry.sessionId) != null) return null;
    if (!entry.facts.hasPrompt && selectDialogRun.get(entry.sessionId) !== undefined) return null;
    const { origin, device } = originRecord(entry);
    const recorded = selectFolder.get(entry.sessionId)?.folder;
    const folder = recorded === undefined ? (entry.facts.relocatedCwd ?? entry.facts.startCwd) : String(recorded);
    entry.place = folder === null ? null : placeFor(folder, entry.place);
    const project = entry.place?.project;
    const repo = project === undefined ? null : (options.repos?.of(project) ?? null);
    const made = selectMadeName.get(entry.sessionId)?.name;
    const madeName = typeof made === 'string' ? made : null;
    const longName = longNameOf(entry.facts, madeName);
    const startedBy = options.startedBy?.(entry.sessionId) ?? null;
    return {
      sessionId: entry.sessionId,
      file: entry.file,
      name: nameOf(entry.facts, madeName),
      ...(longName === null ? {} : { longName }),
      project: project === undefined ? null : { path: project, name: folderLabel(project), folderGone: folderGone(project), ...(repo === null ? {} : { repo }) },
      folder,
      worktree: entry.place?.worktree ?? null,
      origin,
      device,
      created: entry.facts.created,
      lastActivity: entry.facts.lastActivity,
      length: entry.facts.length,
      link: linkOf(entry),
      ...(startedBy === null ? {} : { startedBy }),
      ...(options.imports === undefined ? {} : { imported: options.imports.record(entry.sessionId) }),
    };
  }

  function flush(): void {
    clearTimeout(flushTimer);
    flushTimer = undefined;
    if (dirty.size === 0 && newOrigins.size === 0) return;
    db.exec('BEGIN');
    try {
      for (const sessionId of newOrigins) {
        const known = knownOrigins.get(sessionId);
        if (known !== undefined) insertOrigin.run(sessionId, known.origin, known.device);
      }
      for (const file of dirty) {
        const entry = entries.get(file);
        if (entry === undefined) deleteRow.run(file);
        else upsertRow.run(file, entry.sessionId, entry.to, JSON.stringify({ facts: entry.facts, place: entry.place, repo: entry.listed?.project?.repo }));
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    dirty.clear();
    newOrigins.clear();
  }

  function save(file: string): void {
    dirty.add(file);
    if (flushTimer !== undefined) return;
    flushTimer = setTimeout(flush, flushMs);
    flushTimer.unref();
  }

  function changed(entry: Entry): void {
    save(entry.file);
    relist(entry);
  }

  function relocated(entry: Entry, before: string | null | undefined): void {
    const folder = entry.facts.relocatedCwd;
    if (before !== undefined && folder !== null && folder !== before) options.moved?.(entry.sessionId, folder);
  }

  function follow(before: string | null, entry: Entry): SessionListEvent {
    relocated(entry, before);
    entry.listed = listedOf(entry);
    return entry.listed === null ? { type: 'session-removed', sessionId: entry.sessionId } : { type: 'session-changed', session: entry.listed };
  }

  function relist(entry: Entry): void {
    const before = entry.listed;
    const after = listedOf(entry);
    entry.listed = after;
    if (after === null) {
      if (before !== null) emit({ type: 'session-removed', sessionId: entry.sessionId });
    } else if (before === null) {
      const left = held.get(entry.sessionId);
      if (left === undefined) {
        emit({ type: 'session-added', session: after });
        return;
      }
      clearTimeout(left.timer);
      held.delete(entry.sessionId);
      emit(follow(left.relocated, entry));
    } else if (JSON.stringify(before) !== JSON.stringify(after)) {
      emit({ type: 'session-changed', session: after });
    }
  }

  function runJob(job: WorkerJob, onMessage: (message: FromWorker) => void): Promise<boolean> {
    return new Promise((resolve) => {
      const current = new Worker(new URL('./worker.ts', import.meta.url), { workerData: job });
      let failed = false;
      worker = current;
      current.on('message', (message: FromWorker) => {
        if (message.type === 'skipped') options.log?.('session-list-skipped', { file: message.file, error: message.error });
        if (!closed) onMessage(message);
      });
      current.once('error', (error) => {
        failed = true;
        options.log?.('session-list-failed', { error: String(error) });
      });
      current.once('exit', (code) => {
        worker = undefined;
        resolve(!failed && code === 0);
      });
    });
  }

  function enqueue(job: () => Promise<void>): Promise<void> {
    const run = jobs.then(() => (closed ? undefined : job()));
    jobs = run.catch(() => {});
    return run;
  }

  function onRead(message: FromWorker): void {
    const entry = entries.get(message.file);
    if (entry === undefined || entry.waiting === null) return;
    const waiting = entry.waiting;
    entry.waiting = null;
    if (message.type === 'skipped') return;
    const before = entry.listed === null ? undefined : entry.facts.relocatedCwd;
    entry.facts = message.facts;
    entry.tree = message.tree ?? null;
    entry.to = message.to;
    relocated(entry, before);
    changed(entry);
    for (const event of waiting) handle(event);
  }

  const blankEntry = (file: string, sessionId: string): Entry => ({ sessionId, file, facts: emptyFacts(), to: 0, tree: null, waiting: null, place: null, listed: null });

  function keep(entry: Entry): void {
    entries.set(entry.file, entry);
    bySession.set(entry.sessionId, [...(bySession.get(entry.sessionId) ?? []), entry]);
  }

  function readAgain(entry: Entry, waiting: LinesEvent[]): void {
    entry.waiting = waiting;
    reads.add(entry.file);
    if (reading) return;
    reading = true;
    void enqueue(async () => {
      while (reads.size > 0 && !closed) {
        const files = [...reads];
        reads.clear();
        await runJob({ type: 'read', files, sentPrompts: sentOf(files) }, onRead);
        for (const file of files) {
          const entry = entries.get(file);
          if (entry !== undefined && !reads.has(file)) entry.waiting = null;
        }
      }
    }).finally(() => {
      reading = false;
    });
  }

  function handle(event: LinesEvent): void {
    const file = event.file.path;
    let entry = entries.get(file);
    if (entry === undefined) {
      entry = blankEntry(file, event.file.sessionId);
      keep(entry);
    }
    if (entry.waiting !== null) {
      entry.waiting.push(event);
      return;
    }
    const before = entry.listed === null ? undefined : entry.facts.relocatedCwd;
    if (event.from === 0) {
      entry.facts = emptyFacts();
      entry.tree = createTree();
      entry.to = 0;
    } else if (event.to <= entry.to) {
      return;
    }
    if (entry.tree === null || event.from > entry.to) {
      readAgain(entry, [event]);
      return;
    }
    fold(entry.facts, entry.tree, event, entry.sessionId);
    entry.to = event.to;
    relocated(entry, before);
    changed(entry);
  }

  function remove(file: string): void {
    const dropped = dropping.delete(file);
    const entry = entries.get(file);
    if (entry === undefined) return;
    entries.delete(file);
    const rest = (bySession.get(entry.sessionId) ?? []).filter((item) => item !== entry);
    if (rest.length === 0) bySession.delete(entry.sessionId);
    else bySession.set(entry.sessionId, rest);
    reads.delete(file);
    save(file);
    if (entry.listed === null) return;
    const kept = rest.find((item) => item.listed !== null);
    if (kept !== undefined) {
      emit(follow(entry.facts.relocatedCwd, kept));
      return;
    }
    if (dropped) {
      emit({ type: 'session-removed', sessionId: entry.sessionId });
      return;
    }
    const timer = setTimeout(() => {
      held.delete(entry.sessionId);
      if (!closed) emit({ type: 'session-removed', sessionId: entry.sessionId });
    }, options.goneMs ?? goneMs);
    timer.unref();
    held.set(entry.sessionId, { file: entry.file, listed: entry.listed, relocated: entry.facts.relocatedCwd, timer });
  }

  function onTranscript(event: TranscriptEvent): void {
    if (closed || event.file.kind !== 'transcript') return;
    if (event.type === 'lines') handle(event);
    else if (event.type === 'gone') remove(event.file.path);
  }

  function take(message: FromWorker, saved: ReadonlyMap<string, Place>): void {
    if (entries.has(message.file)) return;
    const entry = blankEntry(message.file, path.basename(message.file, '.jsonl'));
    entry.place = saved.get(message.file) ?? null;
    keep(entry);
    if (message.type === 'skipped') {
      readAgain(entry, []);
      return;
    }
    entry.facts = message.facts;
    entry.to = message.to;
    changed(entry);
  }

  function load(): boolean {
    const keys = Object.keys(emptyFacts());
    const rows = db
      .prepare('SELECT file, session_id, read_to, data FROM session_list')
      .all()
      .filter((row) => String(row.file).startsWith(prefix))
      .map((row) => ({ row, ...(JSON.parse(String(row.data)) as { facts: Facts; place?: Place | null; repo?: string }) }));
    if (rows.some(({ facts }) => keys.some((key) => !(key in facts)))) return false;
    for (const { row, facts, place, repo } of rows) {
      const file = String(row.file);
      if (!fs.existsSync(file)) {
        deleteRow.run(file);
        continue;
      }
      const entry: Entry = { sessionId: String(row.session_id), file, facts: { ...emptyFacts(), ...facts }, to: Number(row.read_to), tree: null, waiting: null, place: place ?? null, listed: null };
      keep(entry);
      if (place != null) options.repos?.seed(place.project, repo ?? null);
      entry.listed = listedOf(entry);
    }
    return true;
  }

  async function fill(): Promise<void> {
    const saved = new Map<string, Place>();
    for (const row of db.prepare('SELECT file, data FROM session_list').all()) {
      const file = String(row.file);
      if (!file.startsWith(prefix)) continue;
      const place = (JSON.parse(String(row.data)) as { place?: Place | null }).place;
      if (place != null) saved.set(file, place);
      deleteRow.run(file);
    }
    const complete = await runJob({ type: 'fill', projects, sentPrompts: [...(options.sentPrompts?.all() ?? [])] }, (message) => take(message, saved));
    if (!complete || closed) return;
    flush();
    db.prepare('INSERT INTO session_list_folders (path) VALUES (?) ON CONFLICT (path) DO NOTHING').run(projects);
  }

  const listed = (): ListedSession[] => [...[...entries.values()].flatMap((entry) => (entry.listed === null ? [] : [entry.listed])), ...[...held.values()].map((item) => item.listed)];

  const filled = db.prepare('SELECT path FROM session_list_folders WHERE path = ?').get(projects) !== undefined && load();
  const unsubscribe = options.transcripts.subscribe(onTranscript);
  const unsubscribeApp = options.appRecords?.subscribe((sessionIds) => {
    if (closed) return;
    for (const entry of entries.values()) {
      const link = entry.listed?.link;
      if (sessionIds.has(entry.sessionId) || (link?.kind === 'fork' && sessionIds.has(link.source))) relist(entry);
    }
  });
  const repoListeners = new Set<(repos: Record<string, string | null>) => void>();
  let foundRepos: Record<string, string | null> = {};
  let repoTimer: NodeJS.Timeout | undefined;
  const unsubscribeRepos = options.repos?.subscribe((project) => {
    if (closed) return;
    const repo = options.repos?.of(project) ?? null;
    for (const entry of entries.values()) {
      if (entry.place?.project !== project) continue;
      save(entry.file);
      if (entry.listed?.project == null) continue;
      const { repo: _old, ...rest } = entry.listed.project;
      entry.listed = { ...entry.listed, project: { ...rest, ...(repo === null ? {} : { repo }) } };
    }
    foundRepos = { ...foundRepos, [project]: repo };
    repoTimer ??= setTimeout(() => {
      repoTimer = undefined;
      const repos = foundRepos;
      foundRepos = {};
      callEach(repoListeners, [repos]);
    }, repoWaitMs);
    repoTimer.unref();
  });
  const appWait = new Promise<void>((resolve) => {
    const known = (): void => {
      clearTimeout(timer);
      if (!appKnown && !closed) {
        appKnown = true;
        for (const entry of entries.values()) relist(entry);
      }
      resolve();
    };
    const timer = setTimeout(known, options.appRecordsWaitMs ?? appRecordsWaitMs);
    timer.unref();
    void (options.appRecords?.ready ?? Promise.resolve()).then(known, known);
  });
  const drained = async (): Promise<void> => {
    for (let tail = jobs; ; tail = jobs) {
      await tail;
      if (tail === jobs) return;
    }
  };
  const ready = Promise.all([filled ? Promise.resolve() : enqueue(fill), appWait, options.transcripts.ready?.catch(() => {})]).then(drained);

  return {
    ready,
    list: listed,
    get: (sessionId) => bySession.get(sessionId)?.[0]?.listed ?? held.get(sessionId)?.listed ?? undefined,
    links(transcriptId) {
      const sessionId = sessionOf(transcriptId);
      const sessions = listed();
      return {
        link: sessions.find((session) => session.sessionId === sessionId)?.link ?? null,
        forks: sessions.filter((session) => session.link?.kind === 'fork' && session.link.source === sessionId).map((session) => session.sessionId),
        children: sessions.filter((session) => session.link?.kind === 'child' && session.link.parent === sessionId).map((session) => session.sessionId),
        chain: [...(options.appRecords?.facts(sessionId)?.priorCliSessionIds ?? []), sessionId],
        newest: sessionId,
      };
    },
    olderFiles(sessionId) {
      const older = new Set(options.appRecords?.facts(sessionId)?.priorCliSessionIds ?? []);
      return [...entries.values()].filter((entry) => older.has(entry.sessionId)).map((entry) => entry.file).sort();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    originKnown: (sessionId) => selectOrigin.get(sessionId) !== undefined,
    relist(sessionId) {
      for (const entry of entries.values()) if (entry.sessionId === sessionId) relist(entry);
    },
    removing(files) {
      for (const file of files) dropping.add(file);
      return () => {
        for (const file of files) {
          if (fs.existsSync(file)) {
            dropping.delete(file);
            continue;
          }
          const sessionId = path.basename(file, '.jsonl');
          const item = held.get(sessionId);
          if (item?.file !== file) continue;
          clearTimeout(item.timer);
          held.delete(sessionId);
          dropping.delete(file);
          emit({ type: 'session-removed', sessionId });
        }
      };
    },
    onRepos(listener) {
      repoListeners.add(listener);
      return () => repoListeners.delete(listener);
    },
    nameless(sessionId) {
      const entry = bySession.get(sessionId)?.[0];
      return entry !== undefined && namelessOf(entry.facts);
    },
    recordOrigin(sessionId, origin) {
      insertOrigin.run(sessionId, origin, options.device);
      knownOrigins.delete(sessionId);
    },
    async close() {
      closed = true;
      for (const item of held.values()) clearTimeout(item.timer);
      unsubscribe();
      unsubscribeApp?.();
      unsubscribeRepos?.();
      clearTimeout(repoTimer);
      await worker?.terminate();
      await jobs;
      flush();
    },
  };
}
