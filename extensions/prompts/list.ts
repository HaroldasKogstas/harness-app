import { compareTextLoose, parseQuery, type ListedSession, type ListSort, type PromptRecord } from '@harness/extension-api';
import { promptSorts, sessionLabel, type Filters, type Group, type PromptSort, type Row } from './shared.ts';

export type Entry = Row & { lower: string; bare: boolean };

export type View = { rows: Entry[]; groups: Group[]; sent: number; drafts: number };

export type ProjectCount = { path: string; name: string; sessions: number };

export const noProject = 'No Project';

const projectKey = (path: string): string => path.toLowerCase().replace(/\//g, '\\').replace(/\\+$/, '');

const baseName = (path: string): string => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;

export const isBareCommand = (text: string): boolean => /^\/\S+$/.test(text.trim());

export function entriesOf(records: readonly PromptRecord[], sessionOf: (sessionId: string) => ListedSession | undefined): Entry[] {
  const projects = new Map<string, { path: string; name: string }>();
  const known = (project: { path: string; name: string }): { path: string; name: string } => {
    const key = projectKey(project.path);
    const found = projects.get(key);
    if (found !== undefined) return found;
    projects.set(key, project);
    return project;
  };
  const listed = records.map((record) => (record.sessionId === null ? undefined : sessionOf(record.sessionId)));
  for (const session of listed) if (session?.project != null) known({ path: session.project.path, name: session.project.name });
  return records.map((record, index): Entry => {
    const session = listed[index];
    const path = session?.project?.path ?? record.project;
    return {
      key: record.key,
      place: record.place,
      text: record.text,
      sessionId: record.sessionId,
      uuid: record.uuid,
      session: session?.name ?? null,
      listed: session !== undefined,
      project: path == null ? null : known({ path, name: baseName(path) }),
      time: record.time,
      first: record.first,
      lower: record.text.toLowerCase(),
      bare: isBareCommand(record.text),
    };
  });
}

export function projectsOf(entries: readonly Entry[]): ProjectCount[] {
  const counts = new Map<string, ProjectCount>();
  for (const entry of entries) {
    const path = entry.project?.path ?? '';
    const known = counts.get(path) ?? { path, name: entry.project?.name ?? noProject, sessions: 0 };
    known.sessions++;
    counts.set(path, known);
  }
  return [...counts.values()].sort((a, b) => compareTextLoose(a.name, b.name));
}

export function filtered(entries: readonly Entry[], filters: Filters): Entry[] {
  const terms = parseQuery(filters.text);
  const wanted = terms.include.map((term) => term.toLowerCase());
  const unwanted = terms.exclude.map((term) => term.toLowerCase());
  const off = new Set(filters.offProjects);
  return entries.filter((entry) => {
    if (filters.show === 'sent' ? entry.place !== 'sent' : filters.show === 'drafts' && entry.place === 'sent') return false;
    if ((filters.first && !entry.first) || (!filters.commands && entry.bare)) return false;
    if (filters.noProjects || off.has(entry.project?.path ?? '')) return false;
    return wanted.every((term) => entry.lower.includes(term)) && !unwanted.some((term) => entry.lower.includes(term));
  });
}

const byTime =
  (down: boolean) =>
  (a: Entry, b: Entry): number => {
    if (a.time === null || b.time === null) return a.time === b.time ? 0 : a.time === null ? 1 : -1;
    return down ? b.time - a.time : a.time - b.time;
  };

const byKey = (a: Entry, b: Entry): number => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

const newestFirst = byTime(true);

function groupsOf(rows: readonly Entry[], keyOf: (entry: Entry) => string, labelOf: (entry: Entry) => string, newestOf?: (entry: Entry) => number): Group[] {
  const groups: Group[] = [];
  let last: string | null = null;
  rows.forEach((row, at) => {
    const key = keyOf(row);
    const open = groups.at(-1);
    if (key === last && open !== undefined) open.count++;
    else {
      const newest = newestOf?.(row) ?? -Infinity;
      groups.push({ at, label: labelOf(row), count: 1, ...(Number.isFinite(newest) ? { newest } : {}) });
    }
    last = key;
  });
  return groups;
}

const sortOf = (sort: ListSort): PromptSort => (promptSorts as readonly string[]).includes(sort.by) ? (sort.by as PromptSort) : 'date';

export function sorted(entries: readonly Entry[], sort: ListSort): View {
  const down = sort.direction === 'desc';
  const sign = down ? -1 : 1;
  const rows = [...entries];
  let groups: Group[] = [];
  const by = sortOf(sort);
  if (by === 'date') rows.sort((a, b) => byTime(down)(a, b) || byKey(a, b));
  else if (by === 'length') rows.sort((a, b) => sign * (a.text.length - b.text.length) || newestFirst(a, b) || byKey(a, b));
  else if (by === 'project') {
    const nameOf = (entry: Entry): string => entry.project?.name ?? noProject;
    const pathOf = (entry: Entry): string => entry.project?.path ?? '';
    const names = [...new Set(entries.map(nameOf))].sort(compareTextLoose);
    const rank = new Map(names.map((name, index) => [name, index]));
    rows.sort((a, b) => sign * ((rank.get(nameOf(a)) ?? 0) - (rank.get(nameOf(b)) ?? 0)) || (pathOf(a) < pathOf(b) ? -1 : pathOf(a) > pathOf(b) ? 1 : 0) || newestFirst(a, b) || byKey(a, b));
    groups = groupsOf(rows, pathOf, nameOf);
  } else {
    const groupOf = (entry: Entry): string => entry.sessionId ?? '';
    const newest = new Map<string, number>();
    for (const entry of entries) if (entry.time !== null) newest.set(groupOf(entry), Math.max(newest.get(groupOf(entry)) ?? -Infinity, entry.time));
    const timeOf = (entry: Entry): number => newest.get(groupOf(entry)) ?? -Infinity;
    rows.sort((a, b) => sign * (timeOf(a) - timeOf(b) || (groupOf(a) < groupOf(b) ? -1 : groupOf(a) > groupOf(b) ? 1 : 0)) || byTime(false)(a, b) || byKey(a, b));
    groups = groupsOf(rows, groupOf, sessionLabel, timeOf);
  }
  const sent = rows.filter((row) => row.place === 'sent').length;
  return { rows, groups, sent, drafts: rows.length - sent };
}

export const rowOf = ({ lower: _lower, bare: _bare, ...row }: Entry): Row => row;
