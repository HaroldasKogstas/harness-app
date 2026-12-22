import type { z } from '@harness/extension-api';
import type { GitServer } from '../server.ts';
import type { BlameBand, BlameLines, GitPart } from '../shared.ts';
import { decodeText } from './commit.ts';
import { createJobs, failure, revOf } from './history.ts';

export type BlamePart = GitPart<'blameLines', 'blame'> & { cancel(job: string): void };

type Band = z.infer<typeof BlameBand>;

export type BlameEntry = { sha: string; final: number; count: number };
export type BlameCommit = { author: string; time: number; subject: string; previous: { sha: string; path: string } | null };
export type BlameState = { entries: BlameEntry[]; commits: Map<string, BlameCommit>; text: string[] };

const header = /^([0-9a-f]{40,64}) (\d+) (\d+)(?: (\d+))?$/;

export function createBlameParser() {
  const state: BlameState = { entries: [], commits: new Map(), text: [] };
  let rest = '';
  let current: BlameCommit | null = null;
  const line = (text: string): void => {
    if (text.startsWith('\t')) {
      state.text.push(text.slice(1));
      return;
    }
    const head = header.exec(text);
    if (head !== null) {
      const sha = head[1] as string;
      current = state.commits.get(sha) ?? null;
      if (current === null) {
        current = { author: '', time: 0, subject: '', previous: null };
        state.commits.set(sha, current);
      }
      if (head[4] !== undefined) state.entries.push({ sha, final: Number(head[3]), count: Number(head[4]) });
      return;
    }
    if (current === null) return;
    const space = text.indexOf(' ');
    const key = space < 0 ? text : text.slice(0, space);
    const value = space < 0 ? '' : text.slice(space + 1);
    if (key === 'author') current.author = value;
    else if (key === 'author-time') current.time = Number(value) * 1000;
    else if (key === 'summary') current.subject = value;
    else if (key === 'previous') {
      const at = value.indexOf(' ');
      if (at > 0) current.previous = { sha: value.slice(0, at), path: value.slice(at + 1) };
    }
  };
  return {
    state,
    push(chunk: string): void {
      rest += chunk;
      const lines = rest.split('\n');
      rest = lines.pop() ?? '';
      for (const one of lines) line(one.endsWith('\r') ? one.slice(0, -1) : one);
    },
    end(): BlameState {
      if (rest !== '') line(rest);
      rest = '';
      return state;
    },
  };
}

export function parseBlame(text: string): BlameState {
  const parser = createBlameParser();
  parser.push(text);
  return parser.end();
}

export function bandsOf(state: Pick<BlameState, 'entries' | 'commits'>, lineCount: number): Band[] {
  const total = state.entries.reduce((most, entry) => Math.max(most, entry.final - 1 + entry.count), lineCount);
  const owner = new Array<string | undefined>(total);
  for (const entry of state.entries) for (let at = entry.final - 1; at < entry.final - 1 + entry.count; at++) if (at >= 0) owner[at] = entry.sha;
  const bands: Band[] = [];
  let last: Band | null = null;
  for (let at = 0; at < total; at++) {
    const sha = owner[at];
    if (sha === undefined) {
      last = null;
      continue;
    }
    if (last !== null && last.sha === sha) {
      last.count++;
      continue;
    }
    const commit = state.commits.get(sha);
    last = { sha, author: commit?.author ?? '', time: commit?.time ?? 0, subject: commit?.subject ?? '', from: at + 1, count: 1, previous: commit?.previous ?? null };
    bands.push(last);
  }
  return bands;
}

export function fileLines(text: string): string[] {
  const lines = text.split('\n').map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line));
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

export function createBlame(git: GitServer): BlamePart {
  const { api } = git;
  const jobs = createJobs<z.input<typeof BlameLines>>('blame', (job) => api.changed('blameLines', job));

  return {
    data: {
      blameLines: (job) => jobs.read(job),
    },
    actions: {
      blame: ({ repo, rev: asked, path }) => {
        const rev = revOf(asked);
        const folder = git.repos.pathOf(repo) ?? repo;
        const parser = createBlameParser();
        const state = { text: [] as string[], done: false, error: null as string | null };
        const job = jobs.start(
          () => ({ path, rev, lines: bandsOf(parser.state, state.text.length), text: state.text, done: state.done, error: state.error }),
          async (control) => {
            const finish = (error: string | null): void => {
              state.done = true;
              state.error = error;
              control.changed(true);
            };
            try {
              const blob = await api.core.repos.read({ folder, args: ['cat-file', 'blob', `${rev}:${path}`], kind: 'blob', wait: 'user' });
              if (control.canceled()) return finish('The read was canceled.');
              if (!blob.ok) return finish(failure(blob));
              if (blob.cut) return finish('The file is too large for Blame.');
              if (blob.stdout.includes('\0')) return finish('Blame shows only text files.');
              const bytes = blob.stdout.includes('\ufffd') ? await api.core.repos.readBytes({ folder, args: ['cat-file', 'blob', `${rev}:${path}`], kind: 'blob', wait: 'user' }) : null;
              state.text = fileLines(bytes?.ok === true ? decodeText(bytes.bytes) : blob.stdout);
              control.changed(true);
              const stream = api.core.repos.stream({ folder, args: ['blame', '--incremental', rev, '--', path], kind: 'history', wait: 'user' }, (text) => {
                parser.push(text);
                control.changed();
              });
              control.onCancel(stream.cancel);
              const result = await stream.done;
              parser.end();
              finish(control.canceled() ? 'The read was canceled.' : result.ok ? null : failure(result));
            } catch (error) {
              finish(error instanceof Error ? error.message : String(error));
            }
          },
        );
        return { job };
      },
    },
    cancel: (job) => jobs.cancel(job),
  };
}
