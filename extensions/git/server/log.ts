import { Worker } from 'node:worker_threads';
import type { GitReadKind, GitReadResult, z } from '@harness/extension-api';
import type { GitServer } from '../server.ts';
import type { GitPart, RefLabel as RefLabelSchema } from '../shared.ts';
import { logFormat } from './lanes.ts';
import type { LogRow as LogRowSchema } from '../shared.ts';

export type RefLabel = z.infer<typeof RefLabelSchema>;
type LogRow = z.infer<typeof LogRowSchema>;

export type LogPart = GitPart<'log' | 'searchHits' | 'searches', 'logRows' | 'logFind' | 'logMore' | 'search' | 'forgetSearch' | 'cancelJob'> & { update(repo: string, force?: boolean): void; mergeRows(repo: string, sha: string): Promise<LogRow[]> };

export type StashRow = { sha: string; base: string; message: string; author: string; email: string; time: number };
export type LogStart = { type: 'start'; id: string; head: string | null; upstream: string | null; stashes: StashRow[]; labels: Record<string, RefLabel[]>; tips: string[]; collapsed: string[]; lost: boolean };
export type LogQuestion =
  | { type: 'rows'; id: string; ask: number; from: number; count: number }
  | { type: 'find'; id: string; ask: number; sha: string }
  | { type: 'places'; id: string; ask: number; shas: string[] }
  | { type: 'merge'; id: string; ask: number; sha: string }
  | { type: 'search'; id: string; ask: number; kind: 'message' | 'author' | 'sha'; text: string; scope: 'all' | 'branch' };
export type Found = { row: number | null; merge: string | null };
type Question = LogQuestion extends infer Q ? (Q extends unknown ? Omit<Q, 'ask'> : never) : never;
export type WorkerIn = LogStart | { type: 'text'; id: string; text: string } | { type: 'end'; id: string } | { type: 'drop'; id: string } | LogQuestion;
export type WorkerOut = { type: 'progress' | 'done'; id: string; count: number; commits: number; headRow: number | null } | { type: 'answer'; ask: number; value: unknown };

export type Ref = { name: string; short: string; kind: 'branch' | 'remote' | 'tag'; sha: string; current: boolean; upstream: string | null };

export type LogQuery = { order: 'date' | 'topo'; max: number; hidden: string[]; solo: string[]; activeBranch: boolean; remotes: boolean; tags: boolean; stashes: boolean; collapsed: string[]; reflog: boolean; refs: number; force: number };

export type LogPlan = { tips: string[]; shas: string[]; head: string | null; upstream: string | null; labels: Record<string, RefLabel[]> };

type Snapshot = { id: string; repo: string; key: string; input: string; count: number; commits: number; max: number; done: boolean; endedAt: number; headRow: number | null; error: string | null; used: number; canceled: boolean; cancel(): void };

type Hits = { rows: number[]; shas: string[]; files?: Record<string, string[]>; done: boolean; seconds: number; error: string | null };

const refFormat = '--format=%(HEAD)%00%(refname)%00%(objectname)%00%(*objectname)%00%(upstream)%00%(symref)';
const logCut = 256 * 1024 * 1024;
const perRepo = 2;
const inAll = 6;
const keptJobs = 20;
const recentCount = 10;
const progressMs = 200;
const retryMs = 10_000;

const prefixes: Array<[string, Ref['kind']]> = [
  ['refs/heads/', 'branch'],
  ['refs/remotes/', 'remote'],
  ['refs/tags/', 'tag'],
];

function fields(text: string, size: number): string[][] {
  const parts = text.split('\0');
  const rows: string[][] = [];
  for (let index = 0; index + size <= parts.length; index += size) rows.push(parts.slice(index, index + size).map((part, at) => (at === 0 ? part.replace(/^\s+/, '') : part)));
  return rows;
}

export function parseRefs(text: string): Ref[] {
  const refs: Ref[] = [];
  for (const line of text.split('\n')) {
    const [head = '', name = '', sha = '', peeled = '', upstream = '', symref = ''] = line.split('\0');
    const prefix = prefixes.find(([start]) => name.startsWith(start));
    if (prefix === undefined || sha === '' || symref !== '') continue;
    refs.push({ name, short: name.slice(prefix[0].length), kind: prefix[1], sha: peeled === '' ? sha : peeled, current: head === '*', upstream: upstream === '' ? null : upstream });
  }
  return refs;
}

export function parseStashes(text: string): StashRow[] {
  return fields(text, 6).map(([sha = '', parents = '', message = '', author = '', email = '', time = '0']) => ({ sha, base: parents.split(' ')[0] ?? '', message, author, email, time: Number(time) * 1000 })).filter((stash) => stash.sha !== '' && stash.base !== '');
}

function matches(list: readonly string[], name: string, current = false): boolean {
  return list.some((entry) => {
    if (entry === 'HEAD') return current;
    const clean = entry.replace(/\/\*$/, '');
    const names = clean.startsWith('refs/') ? [clean] : prefixes.map(([start]) => start + clean);
    return names.some((full) => name === full || name.startsWith(`${full}/`));
  });
}

const labelOrder: Record<RefLabel['kind'], number> = { head: 0, branch: 1, remote: 2, tag: 3, stash: 4 };

export function planLog(refs: readonly Ref[], head: string | null, query: LogQuery): LogPlan {
  const visible = (ref: Ref): boolean => (ref.kind !== 'remote' || query.remotes) && (ref.kind !== 'tag' || query.tags) && !matches(query.hidden, ref.name);
  const current = refs.find((ref) => ref.current) ?? null;
  const solo = query.solo.length > 0 || query.activeBranch;
  const tips = new Set<string>();
  if (solo) {
    const chosen = refs.filter((ref) => matches(query.solo, ref.name, ref.current) || (query.activeBranch && ref.current));
    for (const ref of chosen) {
      tips.add(ref.name);
      if (ref.upstream !== null && refs.some((other) => other.name === ref.upstream)) tips.add(ref.upstream);
    }
    if ((query.activeBranch || query.solo.includes('HEAD')) && head !== null) tips.add('HEAD');
  } else {
    for (const ref of refs) if (visible(ref)) tips.add(ref.name);
    if (head !== null) tips.add('HEAD');
  }
  const labels: Record<string, RefLabel[]> = {};
  const label = (sha: string, item: RefLabel): void => {
    (labels[sha] ??= []).push(item);
  };
  if (head !== null && current === null) label(head, { kind: 'head', name: 'HEAD', current: true });
  for (const ref of refs) if (visible(ref)) label(ref.sha, { kind: ref.kind, name: ref.short, current: ref.current });
  for (const list of Object.values(labels)) list.sort((a, b) => Number(b.current) - Number(a.current) || labelOrder[a.kind] - labelOrder[b.kind]);
  const headShown = head !== null && (tips.has('HEAD') || (current !== null && tips.has(current.name)));
  const upstream = current?.upstream != null && tips.has(current.upstream) ? (refs.find((ref) => ref.name === current.upstream)?.sha ?? null) : null;
  const shas = [...tips].map((name) => (name === 'HEAD' ? head : (refs.find((ref) => ref.name === name)?.sha ?? null))).filter((sha): sha is string => sha !== null);
  return { tips: [...tips], shas, head: headShown ? head : null, upstream, labels };
}

export function logArgs(query: Pick<LogQuery, 'order' | 'max'>, extra: string[] = []): string[] {
  return ['log', '--no-color', '--no-decorate', '--no-show-signature', query.order === 'topo' ? '--topo-order' : '--date-order', `--max-count=${query.max}`, '-z', logFormat, ...extra, '--stdin'];
}

const escapeGlob = (text: string): string => text.replace(/[\\*?[\]]/g, (char) => `\\${char}`);
const escapeRegex = (text: string): string => text.replace(/[\\^$.|?*+()[\]{}]/g, (char) => `\\${char}`);

export function searchArgs(kind: 'path' | 'diff', text: string, max: number): string[] {
  const base = ['log', '--no-color', '--no-decorate', '--no-show-signature', '--no-ext-diff', '--no-textconv', `--max-count=${max}`, '--format=%x01%H', '--name-only', '--stdin'];
  if (kind === 'diff') return [...base, '-i', `-G${escapeRegex(text.trim())}`];
  return [...base, '--', `:(icase)*${escapeGlob(text.trim())}*`];
}

export function createSearchParser(onHit: (sha: string, files: string[]) => void): { push(text: string): void; end(): void } {
  let rest = '';
  const take = (record: string): void => {
    const [sha = '', ...files] = record.split('\n');
    const id = sha.trim();
    if (/^[0-9a-f]{7,64}$/.test(id)) onHit(id, files.filter((file) => file !== ''));
  };
  return {
    push(text) {
      const parts = (rest + text).split('\x01');
      rest = parts.pop() ?? '';
      for (const part of parts) take(part);
    },
    end() {
      take(rest);
      rest = '';
    },
  };
}

const failure = (result: Extract<GitReadResult, { ok: false }>): string => result.stderr.trim() || `git stopped: ${result.reason}`;

export function createLog(git: GitServer): LogPart {
  const { api } = git;
  const byRepo = new Map<string, Snapshot[]>();
  const pages = new Map<string, number>();
  const forced = new Map<string, number>();
  const chains = new Map<string, Promise<void>>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const endings = new Map<string, () => void>();
  const waiting = new Map<number, (value: unknown) => void>();
  const jobs = new Map<string, Hits>();
  const stops = new Map<string, () => void>();
  let worker: Worker | null = null;
  let serial = 0;
  let asks = 0;

  const setting = <T>(name: 'maxCommits' | 'commitOrder', fallback: T): T => (api.settings.get(name) as T | undefined) ?? fallback;
  const all = (): Snapshot[] => [...byRepo.values()].flat();

  const notify = (repo: string, now = false): void => {
    if (now) {
      clearTimeout(timers.get(repo));
      timers.delete(repo);
      api.changed('log', repo);
      return;
    }
    if (timers.has(repo)) return;
    timers.set(
      repo,
      setTimeout(() => {
        timers.delete(repo);
        api.changed('log', repo);
      }, progressMs),
    );
  };

  const shownOf = (repo: string): Snapshot | null => {
    const list = byRepo.get(repo) ?? [];
    const newest = list.at(-1);
    if (newest === undefined) return null;
    if (newest.done) return newest;
    return list.findLast((snapshot) => snapshot.done && snapshot.error === null) ?? newest;
  };

  const drop = (snapshot: Snapshot): void => {
    snapshot.canceled = true;
    snapshot.cancel();
    endings.get(snapshot.id)?.();
    endings.delete(snapshot.id);
    worker?.postMessage({ type: 'drop', id: snapshot.id } satisfies WorkerIn);
    const list = (byRepo.get(snapshot.repo) ?? []).filter((item) => item !== snapshot);
    if (list.length === 0) byRepo.delete(snapshot.repo);
    else byRepo.set(snapshot.repo, list);
  };

  const prune = (): void => {
    const kept = (snapshot: Snapshot): boolean => {
      const list = byRepo.get(snapshot.repo) ?? [];
      return list.at(-1) === snapshot || shownOf(snapshot.repo) === snapshot;
    };
    const oldest = (pool: Snapshot[]): Snapshot | undefined => pool.reduce<Snapshot | undefined>((a, b) => (a === undefined || b.used < a.used ? b : a), undefined);
    for (const repo of [...byRepo.keys()]) {
      for (let list = byRepo.get(repo) ?? []; list.length > perRepo; list = byRepo.get(repo) ?? []) {
        const victim = list.find((snapshot) => !kept(snapshot)) ?? list[0];
        if (victim !== undefined) drop(victim);
      }
    }
    while (all().length > inAll) {
      const victim = oldest(all().filter((snapshot) => !kept(snapshot))) ?? oldest(all());
      if (victim !== undefined) drop(victim);
    }
  };

  const finish = (snapshot: Snapshot, error: string | null): void => {
    if (snapshot.canceled) return;
    snapshot.done = true;
    snapshot.endedAt = Date.now();
    snapshot.error = error;
    notify(snapshot.repo, true);
  };

  const failAll = (error: string): void => {
    worker = null;
    for (const snapshot of all()) {
      if (snapshot.done) drop(snapshot);
      else finish(snapshot, error);
    }
    for (const done of endings.values()) done();
    endings.clear();
    for (const answer of waiting.values()) answer(null);
    waiting.clear();
  };

  const port = (): Worker => {
    if (worker !== null) return worker;
    const started = new Worker(new URL('./log-worker.ts', import.meta.url));
    started.unref();
    started.on('message', (message: WorkerOut) => {
      if (message.type === 'answer') {
        waiting.get(message.ask)?.(message.value);
        waiting.delete(message.ask);
        return;
      }
      const snapshot = all().find((item) => item.id === message.id);
      if (snapshot === undefined) return;
      snapshot.count = message.count;
      snapshot.commits = message.commits;
      snapshot.headRow = message.headRow;
      if (message.type === 'done') {
        endings.get(message.id)?.();
        endings.delete(message.id);
      } else if (shownOf(snapshot.repo) === snapshot) notify(snapshot.repo);
    });
    started.on('error', (error: Error) => {
      if (worker === started) failAll(`The commits could not be read: ${error.message}`);
    });
    started.on('exit', () => {
      if (worker === started) failAll('The read of the commits stopped. Refresh the page.');
    });
    worker = started;
    return started;
  };

  const ask = (question: Question): Promise<unknown> => {
    if (worker === null) return Promise.resolve(null);
    const id = ++asks;
    return new Promise((resolve) => {
      waiting.set(id, resolve);
      worker?.postMessage({ ...question, ask: id } as WorkerIn);
    });
  };

  const read = (folder: string, args: string[], kind: GitReadKind, key: string): Promise<GitReadResult> => api.core.repos.read({ folder, args, kind, key, wait: 'user' });

  const load = async (snapshot: Snapshot, query: LogQuery): Promise<void> => {
    const folder = git.repos.pathOf(snapshot.repo) ?? snapshot.repo;
    const solo = query.solo.length > 0 || query.activeBranch;
    const [refsRead, headRead, stashRead, reflogRead] = await Promise.all([
      read(folder, ['for-each-ref', refFormat, 'refs/heads', 'refs/remotes', 'refs/tags'], 'refs', 'log-refs'),
      read(folder, ['rev-parse', '-q', '--verify', 'HEAD^{commit}'], 'meta', 'log-head'),
      query.stashes ? read(folder, ['log', '-g', '-z', '--format=%H%x00%P%x00%gs%x00%aN%x00%aE%x00%at', 'refs/stash', '--'], 'refs', 'log-stashes') : null,
      query.reflog && !solo ? read(folder, ['log', '-g', '--format=%H', 'HEAD', '--'], 'refs', 'log-reflog') : null,
    ]);
    if (snapshot.canceled) return;
    if (!refsRead.ok) return finish(snapshot, failure(refsRead));
    const head = headRead.ok ? headRead.stdout.trim() || null : null;
    const plan = planLog(parseRefs(refsRead.stdout), head, query);
    if (plan.tips.length === 0) return finish(snapshot, null);
    const stashes = stashRead?.ok === true ? parseStashes(stashRead.stdout) : [];
    const lost = reflogRead?.ok === true ? [...new Set(reflogRead.stdout.split('\n').map((line) => line.trim()).filter((line) => /^[0-9a-f]{40,64}$/.test(line)))] : [];
    const target = port();
    const ended = new Promise<void>((resolve) => endings.set(snapshot.id, resolve));
    target.postMessage({ type: 'start', id: snapshot.id, head: plan.head, upstream: plan.upstream, stashes, labels: plan.labels, tips: plan.shas, collapsed: query.collapsed, lost: lost.length > 0 } satisfies WorkerIn);
    snapshot.input = `${[...plan.tips, ...lost].join('\n')}\n`;
    const stream = api.core.repos.stream({ folder, args: logArgs(query, lost.length > 0 ? ['--ignore-missing'] : []), kind: 'log', input: snapshot.input, cutAt: logCut, wait: 'user' }, (text) => {
      if (!snapshot.canceled) target.postMessage({ type: 'text', id: snapshot.id, text } satisfies WorkerIn);
    });
    snapshot.cancel = stream.cancel;
    const result = await stream.done;
    if (snapshot.canceled) return;
    target.postMessage({ type: 'end', id: snapshot.id } satisfies WorkerIn);
    await ended;
    finish(snapshot, result.ok ? null : failure(result));
  };

  const queryOf = async (repo: string): Promise<LogQuery> => {
    const view = await git.repos.data.view(repo);
    const log = view?.log;
    return {
      order: log?.order ?? setting('commitOrder', 'date'),
      max: setting('maxCommits', 50_000) * (pages.get(repo) ?? 1),
      hidden: view?.hidden ?? [],
      solo: view?.solo ?? [],
      activeBranch: log?.activeBranch ?? false,
      remotes: log?.remotes ?? true,
      tags: log?.tags ?? true,
      stashes: log?.stashes ?? true,
      collapsed: log?.collapsed ?? [],
      reflog: log?.reflog ?? false,
      refs: git.refresh.versionsOf(repo).refs,
      force: forced.get(repo) ?? 0,
    };
  };

  const ensure = (repo: string): Promise<void> => {
    const next = (chains.get(repo) ?? Promise.resolve()).then(async () => {
      const query = await queryOf(repo);
      const key = JSON.stringify(query);
      const newest = byRepo.get(repo)?.at(-1);
      if (newest?.key === key && (newest.error === null || Date.now() - newest.endedAt < retryMs)) return;
      const snapshot: Snapshot = { id: `${Date.now().toString(36)}-${++serial}`, repo, key, input: '', count: 0, commits: 0, max: query.max, done: false, endedAt: 0, headRow: null, error: null, used: Date.now(), canceled: false, cancel: () => {} };
      byRepo.set(repo, [...(byRepo.get(repo) ?? []), snapshot]);
      prune();
      api.changed('bisectState', repo);
      void load(snapshot, query).catch((error: unknown) => finish(snapshot, error instanceof Error ? error.message : String(error)));
    });
    const kept = next.catch(() => {});
    chains.set(repo, kept);
    return next;
  };

  const remember = async (repo: string, kind: string, text: string): Promise<void> => {
    if (text.trim() === '') return;
    await api.store.run('INSERT INTO ext_git_searches (repo, kind, query, used_at) VALUES (?, ?, ?, ?) ON CONFLICT (repo, kind, query) DO UPDATE SET used_at = excluded.used_at', [repo, kind, text.trim(), Date.now()]);
    await api.store.run('DELETE FROM ext_git_searches WHERE repo = ? AND rowid NOT IN (SELECT rowid FROM ext_git_searches WHERE repo = ? ORDER BY used_at DESC LIMIT ?)', [repo, repo, recentCount]);
    api.changed('searches', repo);
  };

  const streamSearch = (job: string, repo: string, kind: 'path' | 'diff', text: string, scope: 'all' | 'branch', started: number): void => {
    const shown = shownOf(repo);
    if (shown === null) {
      jobs.set(job, { rows: [], shas: [], done: true, seconds: 0, error: 'The commit list is not loaded yet.' });
      return void api.changed('searchHits', job);
    }
    const folder = git.repos.pathOf(repo) ?? repo;
    const found = new Map<number, { sha: string; files: string[] }>();
    let pending: Array<{ sha: string; files: string[] }> = [];
    let chain = Promise.resolve();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let ended = false;
    const publish = (done: boolean, error: string | null): void => {
      if (!jobs.has(job)) return;
      const rows = [...found.keys()].sort((a, b) => a - b);
      jobs.set(job, { rows, shas: rows.map((row) => found.get(row)?.sha ?? ''), files: Object.fromEntries(rows.map((row) => [found.get(row)?.sha ?? '', found.get(row)?.files ?? []])), done, seconds: (Date.now() - started) / 1000, error });
      api.changed('searchHits', job);
    };
    const place = (): Promise<void> =>
      (chain = chain.then(async () => {
        const batch = pending;
        pending = [];
        if (batch.length === 0) return;
        const places = (await ask({ type: 'places', id: shown.id, shas: batch.map((hit) => hit.sha) })) as Array<number | null> | null;
        batch.forEach((hit, at) => {
          const row = places?.[at];
          if (typeof row === 'number') found.set(row, hit);
        });
      }));
    const parser = createSearchParser((sha, files) => {
      pending.push({ sha, files });
      if (ended) return;
      timer ??= setTimeout(() => {
        timer = null;
        void place().then(() => publish(false, null));
      }, progressMs);
    });
    const ticker = setInterval(() => publish(false, null), 1000);
    const stream = api.core.repos.stream({ folder, args: searchArgs(kind, text, shown.max), kind: 'search', key: `search-${job}`, input: scope === 'branch' ? 'HEAD\n' : shown.input, wait: 'user' }, (part) => parser.push(part));
    const stop = (): void => {
      clearInterval(ticker);
      if (timer !== null) clearTimeout(timer);
      timer = null;
    };
    stops.set(job, () => {
      stop();
      stream.cancel();
    });
    void stream.done.then(async (result) => {
      stops.delete(job);
      ended = true;
      stop();
      parser.end();
      await place();
      publish(true, result.ok || result.reason === 'canceled' ? null : failure(result));
    });
  };

  api.settings.subscribe(() => {
    for (const repo of byRepo.keys()) notify(repo, true);
  });

  return {
    data: {
      log: async (repo) => {
        await ensure(repo);
        const shown = shownOf(repo);
        if (shown === null) return null;
        shown.used = Date.now();
        return { snapshot: shown.id, count: shown.count, done: shown.done, headRow: shown.headRow, more: shown.done && shown.error === null && shown.commits >= shown.max, error: shown.error };
      },
      searchHits: (job) => jobs.get(job) ?? null,
      searches: async (repo) => {
        const rows = await api.store.all<{ kind: 'message' | 'author' | 'sha' | 'path' | 'diff'; query: string }>('SELECT kind, query FROM ext_git_searches WHERE repo = ? ORDER BY used_at DESC LIMIT ?', [repo, recentCount]);
        return rows.map((row) => ({ kind: row.kind, text: row.query }));
      },
    },
    actions: {
      logRows: async ({ repo, snapshot, from, count }) => {
        const found = byRepo.get(repo)?.find((item) => item.id === snapshot);
        if (found === undefined) return { stale: true };
        found.used = Date.now();
        const rows = await ask({ type: 'rows', id: found.id, from, count });
        return Array.isArray(rows) ? { rows } : { stale: true };
      },
      logFind: async ({ repo, sha }) => {
        const shown = shownOf(repo);
        if (shown === null) return { row: null };
        const found = (await ask({ type: 'find', id: shown.id, sha })) as Found | null;
        return found ?? { row: null };
      },
      logMore: ({ repo }) => {
        pages.set(repo, (pages.get(repo) ?? 1) + 1);
        notify(repo, true);
        return null;
      },
      search: ({ repo, kind, text, scope }) => {
        const job = `${Date.now().toString(36)}-${++serial}`;
        const started = Date.now();
        jobs.set(job, { rows: [], shas: [], done: false, seconds: 0, error: null });
        void remember(repo, kind, text);
        while (jobs.size > keptJobs) {
          const old = jobs.keys().next().value as string;
          stops.get(old)?.();
          stops.delete(old);
          jobs.delete(old);
        }
        if (kind === 'path' || kind === 'diff') {
          streamSearch(job, repo, kind, text, scope, started);
          return { job };
        }
        void (async (): Promise<Hits> => {
          const shown = shownOf(repo);
          if (shown === null) return { rows: [], shas: [], done: true, seconds: 0, error: 'The commit list is not loaded yet.' };
          const hits = (await ask({ type: 'search', id: shown.id, kind, text, scope })) as { rows: number[]; shas: string[] } | null;
          return { rows: hits?.rows ?? [], shas: hits?.shas ?? [], done: true, seconds: (Date.now() - started) / 1000, error: null };
        })().then((hits) => {
          if (!jobs.has(job)) return;
          jobs.set(job, hits);
          api.changed('searchHits', job);
        });
        return { job };
      },
      forgetSearch: async ({ repo, kind, text }) => {
        await api.store.run('DELETE FROM ext_git_searches WHERE repo = ? AND kind = ? AND query = ?', [repo, kind, text]);
        api.changed('searches', repo);
        return null;
      },
      cancelJob: ({ job }) => {
        git.blame.cancel(job);
        git.history.cancel(job);
        git.claude.cancel(job);
        const stop = stops.get(job);
        stops.delete(job);
        if (stop === undefined) jobs.delete(job);
        else stop();
        return null;
      },
    },
    update(repo, force = false) {
      if (force) forced.set(repo, (forced.get(repo) ?? 0) + 1);
      if (byRepo.has(repo)) notify(repo, true);
    },
    async mergeRows(repo, sha) {
      const shown = shownOf(repo);
      if (shown === null) return [];
      const rows = await ask({ type: 'merge', id: shown.id, sha });
      return Array.isArray(rows) ? (rows as LogRow[]) : [];
    },
  };
}
