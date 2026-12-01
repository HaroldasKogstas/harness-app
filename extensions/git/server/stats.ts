import type { z } from '@harness/extension-api';
import { compareText } from '@harness/extension-api';
import type { GitServer } from '../server.ts';
import type { GitPart, Stats } from '../shared.ts';

export type StatsPart = GitPart<never, 'stats'>;

type Result = z.infer<typeof Stats>;

export const statsFormat = '%x1e%aN%x1f%aE%x1f%at%x1f%ai';
const shownFiles = 400;

export function startOfLocalDay(time: number): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function createStatsCounter(range: { from: number | null; to: number | null }) {
  const authors = new Map<string, { name: string; email: string; commits: number }>();
  const weekdays = Array.from({ length: 7 }, () => 0);
  const hours = Array.from({ length: 24 }, () => 0);
  const files = new Map<string, number>();
  const days = new Map<number, number>();
  let total = 0;
  let rest = '';

  const record = (text: string): void => {
    const lines = text.split('\n');
    const [name = '', email = '', seconds = '', iso = ''] = (lines[0] ?? '').split('\x1f');
    const time = Number(seconds) * 1000;
    if (!Number.isFinite(time) || seconds === '') return;
    if ((range.from !== null && time < range.from) || (range.to !== null && time >= range.to)) return;
    total++;
    const key = email.toLowerCase() || name;
    const author = authors.get(key) ?? { name, email, commits: 0 };
    author.commits++;
    authors.set(key, author);
    const parts = /^(\d{4})-(\d{2})-(\d{2}) (\d{2})/.exec(iso);
    if (parts !== null) {
      const weekday = new Date(Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]))).getUTCDay();
      const column = (weekday + 6) % 7;
      const hour = Number(parts[4]) % 24;
      weekdays[column] = (weekdays[column] ?? 0) + 1;
      hours[hour] = (hours[hour] ?? 0) + 1;
    }
    const day = startOfLocalDay(time);
    days.set(day, (days.get(day) ?? 0) + 1);
    for (const file of lines.slice(1)) {
      const path = file.trim();
      if (path !== '') files.set(path, (files.get(path) ?? 0) + 1);
    }
  };

  return {
    add(text: string): void {
      const parts = (rest + text).split('\x1e');
      rest = parts.pop() ?? '';
      for (const part of parts) if (part.trim() !== '') record(part);
    },
    result(): Result {
      if (rest.trim() !== '') record(rest);
      rest = '';
      return {
        total,
        authors: [...authors.values()].sort((a, b) => b.commits - a.commits || compareText(a.name, b.name)),
        weekdays,
        hours,
        files: [...files.entries()]
          .map(([path, changes]) => ({ path, changes }))
          .sort((a, b) => b.changes - a.changes || compareText(a.path, b.path))
          .slice(0, shownFiles),
        days: [...days.entries()].map(([day, commits]) => ({ day, commits })).sort((a, b) => a.day - b.day),
      };
    },
  };
}

export function createStats(git: GitServer): StatsPart {
  return {
    data: {},
    actions: {
      stats: async ({ repo, from, to }) => {
        const counter = createStatsCounter({ from, to });
        const args = ['-c', 'core.quotePath=false', 'log', 'HEAD', `--format=${statsFormat}`, '--name-only', '--no-renames', '--no-color', ...(from === null ? [] : [`--since=@${Math.floor(from / 1000)}`])];
        const stream = git.api.core.repos.stream({ folder: git.repos.pathOf(repo) ?? repo, args, kind: 'history', wait: 'user' }, (text) => counter.add(text));
        const result = await stream.done;
        if (!result.ok && !/does not have any commits|unknown revision|bad revision/.test(result.stderr)) throw new Error(result.stderr.trim() || `git ${result.reason}`);
        return counter.result();
      },
    },
  };
}
