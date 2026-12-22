import { compareTextLoose, type ListSort } from '@harness/extension-api';
import { sessionLabel, type Group, type ListAnswer, type Row } from './shared.ts';

export type PlacedRow = Row & { device: string | null; folder: string | null };

export type Source = Omit<ListAnswer, 'from' | 'rows'> & { device: string | null; rows: PlacedRow[] };

export type Merged = Omit<ListAnswer, 'from' | 'rows'> & { rows: PlacedRow[]; short: Array<string | null> };

type Home = (project: { path: string; name: string }) => { path: string; name: string; here: boolean };

export const ownRow = (row: Row): PlacedRow => ({ ...row, device: null, folder: row.project?.path ?? null });

export function peerRow(device: string, row: Row, home: Home): PlacedRow {
  const place = row.project === null ? null : home(row.project);
  return { ...row, key: `${device} ${row.key}`, device, project: place === null ? null : { path: place.path, name: place.name }, folder: place?.here === true ? place.path : null };
}

const textOrder = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const byTime = (a: PlacedRow, b: PlacedRow, down: boolean): number => {
  if (a.time === null || b.time === null) return a.time === b.time ? 0 : a.time === null ? 1 : -1;
  return down ? b.time - a.time : a.time - b.time;
};

const groupKey: Record<string, (row: PlacedRow) => string> = {
  project: (row) => row.project?.path ?? '',
  session: (row) => `${row.device ?? ''} ${row.sessionId ?? ''}`,
};

type Head = { row: PlacedRow; newest: number };

function orderOf(sort: ListSort): (a: Head, b: Head) => number {
  const sign = sort.direction === 'desc' ? -1 : 1;
  const last = (a: PlacedRow, b: PlacedRow): number => textOrder(a.key, b.key);
  if (sort.by === 'length') return (a, b) => sign * (a.row.text.length - b.row.text.length) || byTime(a.row, b.row, true) || last(a.row, b.row);
  if (sort.by === 'project') return (a, b) => sign * compareTextLoose(a.row.project?.name ?? 'No Project', b.row.project?.name ?? 'No Project') || textOrder(a.row.project?.path ?? '', b.row.project?.path ?? '') || byTime(a.row, b.row, true) || last(a.row, b.row);
  if (sort.by === 'session') return (a, b) => sign * (a.newest - b.newest) || textOrder(groupKey['session']?.(a.row) ?? '', groupKey['session']?.(b.row) ?? '');
  return (a, b) => byTime(a.row, b.row, sort.direction === 'desc') || last(a.row, b.row);
}

export function mergePrompts(sources: readonly Source[], sort: ListSort): Merged {
  const order = orderOf(sort);
  const keyOf = groupKey[sort.by];
  const lists = sources.map((source) => ({ source, at: 0, group: -1 }));
  const counts = new Map<string, number>();
  if (keyOf !== undefined)
    for (const { rows, groups } of sources)
      for (const group of groups) {
        const first = rows[group.at];
        if (first !== undefined) counts.set(keyOf(first), (counts.get(keyOf(first)) ?? 0) + group.count);
      }
  const headOf = (list: (typeof lists)[number]): Head | null => {
    const row = list.source.rows[list.at];
    if (row === undefined) return null;
    while ((list.source.groups[list.group + 1]?.at ?? Infinity) <= list.at) list.group++;
    const group = list.source.groups[list.group];
    return { row, newest: group?.newest ?? row.time ?? -Infinity };
  };
  const rows: PlacedRow[] = [];
  let short: Array<string | null> = [];
  for (;;) {
    short = lists.filter((list) => list.at >= list.source.rows.length && list.source.rows.length < list.source.total).map((list) => list.source.device);
    if (short.length > 0) break;
    let pick: { list: (typeof lists)[number]; head: Head } | null = null;
    for (const list of lists) {
      const head = headOf(list);
      if (head !== null && (pick === null || order(head, pick.head) < 0)) pick = { list, head };
    }
    if (pick === null) break;
    rows.push(pick.head.row);
    pick.list.at++;
  }
  const groups: Group[] = [];
  if (keyOf !== undefined)
    rows.forEach((row, at) => {
      const before = rows[at - 1];
      if (before !== undefined && keyOf(before) === keyOf(row)) return;
      groups.push({ at, label: sort.by === 'project' ? (row.project?.name ?? 'No Project') : sessionLabel(row), count: counts.get(keyOf(row)) ?? 1 });
    });
  const projects = new Map<string, ListAnswer['projects'][number]>();
  for (const source of sources) for (const project of source.projects) projects.set(project.path, { ...project, sessions: (projects.get(project.path)?.sessions ?? 0) + project.sessions });
  const sum = (valueOf: (source: Source) => number): number => sources.reduce((total, source) => total + valueOf(source), 0);
  return { version: 0, total: sum((source) => source.total), sent: sum((source) => source.sent), drafts: sum((source) => source.drafts), groups, projects: [...projects.values()].sort((a, b) => compareTextLoose(a.name, b.name)), rows, short };
}
