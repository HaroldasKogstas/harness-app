import type { GitReadResult, z } from '@harness/extension-api';
import type { GitServer } from '../server.ts';
import type { GitPart, HistoryRow } from '../shared.ts';

export type HistoryPart = GitPart<'historyRows', 'history' | 'historyFiles'> & { cancel(job: string): void };

type Row = z.infer<typeof HistoryRow>;

export type JobControl = { changed(now?: boolean): void; onCancel(stop: () => void): void; canceled(): boolean };

const keptJobs = 10;
const paceMs = 250;
const mostFiles = 100_000;

export const failure = (result: Extract<GitReadResult, { ok: false }>): string => result.stderr.trim() || `git stopped: ${result.reason}`;

export function revOf(rev: string | null): string {
  const value = rev ?? 'HEAD';
  if (value.startsWith('-') || value.trim() === '') throw new Error(`"${value}" is not a commit.`);
  return value;
}

export function createJobs<T>(prefix: string, changed: (job: string) => void) {
  type Entry = { read(): T; stops: Array<() => void>; canceled: boolean; timer: ReturnType<typeof setTimeout> | null };
  const jobs = new Map<string, Entry>();
  let serial = 0;
  const stop = (entry: Entry): void => {
    entry.canceled = true;
    for (const one of entry.stops.splice(0)) one();
  };
  return {
    start(read: () => T, run: (control: JobControl) => Promise<void>): string {
      const job = `${prefix}-${Date.now().toString(36)}-${++serial}`;
      const entry: Entry = { read, stops: [], canceled: false, timer: null };
      jobs.set(job, entry);
      while (jobs.size > keptJobs) {
        const oldest = jobs.keys().next().value as string;
        const dropped = jobs.get(oldest);
        if (dropped !== undefined) stop(dropped);
        jobs.delete(oldest);
      }
      const control: JobControl = {
        changed(now = false) {
          if (now) {
            if (entry.timer !== null) clearTimeout(entry.timer);
            entry.timer = null;
            changed(job);
            return;
          }
          if (entry.timer !== null) return;
          entry.timer = setTimeout(() => {
            entry.timer = null;
            changed(job);
          }, paceMs);
        },
        onCancel(one) {
          if (entry.canceled) one();
          else entry.stops.push(one);
        },
        canceled: () => entry.canceled,
      };
      void run(control);
      return job;
    },
    read(job: string): T | null {
      return jobs.get(job)?.read() ?? null;
    },
    cancel(job: string): void {
      const entry = jobs.get(job);
      if (entry !== undefined && !entry.canceled) stop(entry);
    },
  };
}

export const historyFormat = '--format=%x1e%H%x1f%aN%x1f%at%x1f%s';

const shaPattern = /^[0-9a-f]{40,64}$/;

function historyRecord(text: string, path: string): Row | null {
  const newline = text.indexOf('\n');
  const head = newline < 0 ? text : text.slice(0, newline);
  const [sha = '', author = '', time = '', subject = ''] = head.split('\x1f');
  if (!shaPattern.test(sha)) return null;
  let at = path;
  for (const line of newline < 0 ? [] : text.slice(newline + 1).split('\n')) {
    const status = /^[ACDMRTUX]\d*\t(.+)$/.exec(line);
    if (status !== null) {
      at = status[1]?.split('\t').at(-1) ?? at;
      break;
    }
    const added = /^\+\+\+ b\/(.+)$/.exec(line);
    if (added !== null) {
      at = added[1] ?? at;
      break;
    }
  }
  return { sha, author, time: Number(time) * 1000, subject, path: at };
}

export function createHistoryParser(path: string) {
  let rest = '';
  return {
    push(chunk: string): Row[] {
      rest += chunk;
      const parts = rest.split('\x1e');
      rest = parts.pop() ?? '';
      return parts.flatMap((part) => historyRecord(part, path) ?? []);
    },
    end(): Row[] {
      const last = historyRecord(rest, path);
      rest = '';
      return last === null ? [] : [last];
    },
  };
}

export function parseHistory(text: string, path: string): Row[] {
  const parser = createHistoryParser(path);
  return [...parser.push(text), ...parser.end()];
}

export function historyArgs(path: string, rev: string, kind: 'file' | 'folder' | 'lines', lines: readonly [number, number] | null): string[] {
  if (kind === 'lines' && lines !== null) {
    const from = Math.max(1, Math.min(lines[0], lines[1]));
    const to = Math.max(from, lines[0], lines[1]);
    return ['log', '-L', `${from},${to}:${path}`, '--no-color', '--no-ext-diff', '--no-textconv', historyFormat, rev];
  }
  if (kind === 'folder') return ['--literal-pathspecs', 'log', historyFormat, rev, '--', path === '' ? '.' : path];
  return ['--literal-pathspecs', 'log', '--follow', '--name-status', '--no-color', historyFormat, rev, '--', path];
}

export function createHistory(git: GitServer): HistoryPart {
  const { api } = git;
  const jobs = createJobs<{ rows: Row[]; done: boolean; error: string | null }>('history', (job) => api.changed('historyRows', job));
  const folderOf = (repo: string): string => git.repos.pathOf(repo) ?? repo;

  return {
    data: {
      historyRows: (job) => jobs.read(job),
    },
    actions: {
      history: ({ repo, path, from, lines }) => {
        const rev = revOf(from);
        const folder = folderOf(repo);
        const state = { rows: [] as Row[], done: false, error: null as string | null };
        const job = jobs.start(
          () => ({ rows: state.rows, done: state.done, error: state.error }),
          async (control) => {
            const finish = (error: string | null): void => {
              state.done = true;
              state.error = error;
              control.changed(true);
            };
            try {
              let kind: 'file' | 'folder' | 'lines' = lines === null ? 'file' : 'lines';
              if (kind === 'file') {
                const type = path === '' ? null : await api.core.repos.read({ folder, args: ['cat-file', '-t', `${rev}:${path}`], kind: 'meta', wait: 'user' });
                if (type === null || (type.ok && type.stdout.trim() === 'tree')) kind = 'folder';
              }
              if (control.canceled()) return finish('The read was canceled.');
              const parser = createHistoryParser(path);
              const stream = api.core.repos.stream({ folder, args: historyArgs(path, rev, kind, lines), kind: 'history', wait: 'user' }, (text) => {
                const rows = parser.push(text);
                if (rows.length === 0) return;
                state.rows.push(...rows);
                control.changed();
              });
              control.onCancel(stream.cancel);
              const result = await stream.done;
              state.rows.push(...parser.end());
              finish(control.canceled() ? 'The read was canceled.' : result.ok ? null : failure(result));
            } catch (error) {
              finish(error instanceof Error ? error.message : String(error));
            }
          },
        );
        return { job };
      },
      historyFiles: async ({ repo, rev }) => {
        const result = await api.core.repos.read({ folder: folderOf(repo), args: ['ls-tree', '-r', '--name-only', '-z', revOf(rev)], kind: 'refs', key: `history-files:${rev}`, wait: 'user' });
        if (!result.ok) throw new Error(failure(result));
        const paths = result.stdout.split('\0').filter((file) => file !== '');
        return { paths: paths.slice(0, mostFiles), cut: paths.length > mostFiles || result.cut };
      },
    },
    cancel: (job) => jobs.cancel(job),
  };
}
