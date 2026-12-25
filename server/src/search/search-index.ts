import { Worker } from 'node:worker_threads';
import type { TranscriptEvent, TranscriptFile } from '@harness/extension-api';
import type { SearchHit, SearchQuery, Snippet } from '@harness/protocol/search';
import type { Log } from '@harness/protocol/log';
import type { SessionMatch } from './query.ts';
import type { Ranked } from './rank.ts';
import type { PromptText } from './prompt-rows.ts';
import { callEach } from '../listeners.ts';

export type IndexProgress = { building: boolean; done: number; total: number; down?: boolean };

export type IndexChange = { sessions: readonly string[]; prompts: boolean };

export type SearchIndex = {
  progress(): IndexProgress;
  subscribe(listener: (progress: IndexProgress) => void): () => void;
  onChange(listener: (change: IndexChange) => void): () => void;
  search(query: SearchQuery): Promise<SessionMatch[]>;
  rank(query: SearchQuery, lane?: string): Promise<Ranked>;
  searchSession(session: string, query: SearchQuery): Promise<SearchHit[]>;
  snippets(sessions: readonly string[], query: SearchQuery, lane?: string): Promise<Record<string, Snippet[]>>;
  copiedOnly(sessions: readonly string[], query: SearchQuery): Promise<string[]>;
  prompts(sessions: readonly string[] | null): Promise<PromptText[] | null>;
  rebuild(): void;
  madeName(session: string, name: string): void;
  close(): Promise<void>;
};

export type TranscriptEvents = { subscribe(listener: (event: TranscriptEvent) => void): () => void };

export type SessionReads = { sentPrompts: string[]; rewindPoint?: string; olderFiles: string[] };

export type SearchIndexOptions = { dataDir: string; claudeFolder: string; log: Log; transcripts: TranscriptEvents; compactMs?: number; restartMs?: number; hidden?: (session: string) => boolean; sentPrompts?: () => string[]; readOptions?: (session: string) => SessionReads; madeNames?: () => Record<string, string> };

export type WorkerData = { dataDir: string; claudeFolder: string; compactMs: number; sentPrompts: string[]; madeNames?: Record<string, string> };
export type FromWorker =
  | { type: 'progress'; progress: IndexProgress }
  | { type: 'skipped'; file: string; error: string }
  | { type: 'changed'; sessions: string[]; prompts: boolean }
  | { type: 'compacted'; before: number; after: number }
  | { type: 'wants-reads'; sessions: string[] }
  | { type: 'result'; id: number; result: SessionMatch[] | SearchHit[] | Record<string, Snippet[]> | string[] | Ranked | PromptText[] | null }
  | { type: 'failed'; id: number; error: string };
export type ToWorker =
  | { type: 'close' }
  | { type: 'refresh'; file: TranscriptFile; sent: string[] }
  | { type: 'rebuild' }
  | { type: 'made-name'; session: string; name: string }
  | { type: 'reads'; reads: Record<string, SessionReads> }
  | { type: 'search'; id: number; query: SearchQuery; lane?: string | undefined }
  | { type: 'rank'; id: number; query: SearchQuery; lane?: string | undefined }
  | { type: 'search-session'; id: number; session: string; query: SearchQuery; read: SessionReads; lane?: undefined }
  | { type: 'snippets'; id: number; sessions: string[]; query: SearchQuery; reads: Record<string, SessionReads>; lane?: string | undefined }
  | { type: 'copied-only'; id: number; sessions: string[]; query: SearchQuery; lane?: undefined }
  | { type: 'prompts'; id: number; sessions: string[] | null; query?: undefined; lane?: undefined };

export function openSearchIndex(options: SearchIndexOptions): SearchIndex {
  const readsOf = (session: string): SessionReads => options.readOptions?.(session) ?? { sentPrompts: [], olderFiles: [] };
  const allReads = (sessions: readonly string[]): Record<string, SessionReads> => Object.fromEntries(sessions.map((session) => [session, readsOf(session)]));
  const listeners = new Set<(progress: IndexProgress) => void>();
  const changeListeners = new Set<(change: IndexChange) => void>();
  const pending = new Map<number, (result: SessionMatch[] | SearchHit[] | Record<string, Snippet[]> | string[] | Ranked | PromptText[] | null) => void>();
  let gone = false;
  let closing = false;
  let restarts = 0;
  let exited = Promise.resolve();
  let current: IndexProgress = { building: true, done: 0, total: 0 };
  let nextId = 0;
  let worker = startWorker();

  function startWorker(): Worker {
    const workerData: WorkerData = { dataDir: options.dataDir, claudeFolder: options.claudeFolder, compactMs: options.compactMs ?? 60_000, sentPrompts: options.sentPrompts?.() ?? [], madeNames: options.madeNames?.() ?? {} };
    const started = new Worker(new URL('./worker.ts', import.meta.url), { workerData });
    gone = false;
    exited = new Promise<void>((resolve) =>
      started.once('exit', (code) => {
        gone = true;
        for (const settle of pending.values()) settle(null);
        pending.clear();
        resolve();
        if (closing) return;
        options.log('search-worker-exited', { code });
        report({ ...current, building: false, down: true });
        setTimeout(
          () => {
            if (!closing) worker = startWorker();
          },
          Math.min((options.restartMs ?? 5000) * 2 ** restarts++, 600_000),
        ).unref();
      }),
    );
    started.on('message', onMessage);
    started.on('error', (error) => options.log('search-index-failed', { error: String(error) }));
    return started;
  }

  function report(progress: IndexProgress): void {
    current = progress;
    callEach(listeners, [current]);
  }

  function onMessage(message: FromWorker): void {
    if (message.type === 'skipped') {
      options.log('search-index-skipped', { file: message.file, error: message.error });
      return;
    }
    if (message.type === 'changed') {
      callEach(changeListeners, [{ sessions: message.sessions, prompts: message.prompts }]);
      return;
    }
    if (message.type === 'wants-reads') {
      worker.postMessage({ type: 'reads', reads: allReads(message.sessions) } satisfies ToWorker);
      return;
    }
    if (message.type === 'compacted') {
      options.log('search-index-compacted', { before: message.before, after: message.after });
      return;
    }
    if (message.type === 'result' || message.type === 'failed') {
      if (message.type === 'failed') options.log('search-failed', { error: message.error });
      pending.get(message.id)?.(message.type === 'result' ? message.result : null);
      pending.delete(message.id);
      return;
    }
    if (!message.progress.building) restarts = 0;
    report(message.progress);
  }

  const unwatch = options.transcripts.subscribe((event) => {
    if (event.file.kind === 'transcript' || event.file.kind === 'subagent') worker.postMessage({ type: 'refresh', file: event.file, sent: event.file.kind === 'transcript' ? readsOf(event.file.sessionId).sentPrompts : [] } satisfies ToWorker);
  });

  function ask(request: (id: number) => ToWorker): Promise<SessionMatch[] | SearchHit[] | Record<string, Snippet[]> | string[] | Ranked | PromptText[] | null> {
    if (gone) return Promise.resolve(null);
    const id = nextId++;
    return new Promise((resolve) => {
      pending.set(id, resolve);
      worker.postMessage(request(id));
    });
  }

  return {
    progress: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onChange(listener) {
      changeListeners.add(listener);
      return () => changeListeners.delete(listener);
    },
    search: async (query) => (((await ask((id) => ({ type: 'search', id, query }))) ?? []) as SessionMatch[]).filter((match) => options.hidden?.(match.session) !== true),
    rank: async (query, lane) => {
      const ranked = ((await ask((id) => ({ type: 'rank', id, query, lane }))) as Ranked | null) ?? { terms: [], phrase: null, sessions: 0, meanRows: 1, matches: [], near: [] };
      const shown = (match: { session: string }): boolean => options.hidden?.(match.session) !== true;
      return { ...ranked, matches: ranked.matches.filter(shown), near: ranked.near.filter(shown) };
    },
    searchSession: async (session, query) => ((await ask((id) => ({ type: 'search-session', id, session, query, read: readsOf(session) }))) ?? []) as SearchHit[],
    copiedOnly: async (sessions, query) => (sessions.length === 0 ? [] : (((await ask((id) => ({ type: 'copied-only', id, sessions: [...sessions], query }))) ?? []) as string[])),
    prompts: async (sessions) => (await ask((id) => ({ type: 'prompts', id, sessions: sessions === null ? null : [...sessions] }))) as PromptText[] | null,
    snippets: async (sessions, query, lane) => ((await ask((id) => ({ type: 'snippets', id, sessions: [...sessions], query, reads: allReads(sessions), lane }))) ?? {}) as Record<string, Snippet[]>,
    rebuild() {
      report({ building: true, done: 0, total: 0 });
      worker.postMessage({ type: 'rebuild' } satisfies ToWorker);
    },
    madeName(session, name) {
      worker.postMessage({ type: 'made-name', session, name } satisfies ToWorker);
    },
    async close() {
      closing = true;
      unwatch();
      worker.postMessage({ type: 'close' } satisfies ToWorker);
      await exited;
    },
  };
}
