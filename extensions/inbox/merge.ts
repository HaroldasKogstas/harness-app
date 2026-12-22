import { compareText, sortRows, type ListSort } from '@harness/extension-api';
import { eventSorts, type List, type Row } from './shared.ts';

export type Place = { device: string | null; id: number };

export type PlacedRow = Row & { device: string | null; copies: Place[] };

export type Source = { device: string | null; list: List; home(project: { path: string; name: string }): { path: string; name: string } };

export type Merged = { waiting: PlacedRow[]; list: PlacedRow[]; more: boolean; projects: List['projects'] };

const ofAccount = (row: Row): boolean => row.sessionId === null && (row.kind === 'limit' || row.kind === 'forecast');

function onePerLimit(rows: readonly PlacedRow[]): PlacedRow[] {
  const known = new Map<string, PlacedRow>();
  return rows.flatMap((row) => {
    if (!ofAccount(row)) return [row];
    const key = `${row.kind} ${row.text}`;
    const first = known.get(key);
    if (first === undefined) {
      const kept = { ...row };
      known.set(key, kept);
      return [kept];
    }
    first.copies = [...first.copies, ...row.copies];
    first.unread = first.unread && row.unread;
    first.sessions = [...new Set([...first.sessions, ...row.sessions])];
    return [];
  });
}

export function mergeLists(sources: readonly Source[], limit: number, sort: ListSort | null): Merged {
  const place = (source: Source, rows: readonly Row[]): PlacedRow[] => rows.map((row) => ({ ...row, project: row.project === null ? null : { path: source.home(row.project).path, name: source.home(row.project).name }, device: source.device, copies: [{ device: source.device, id: row.id }] }));
  const several = sources.length > 1;
  const waiting = sources.flatMap((source) => place(source, source.list.waiting));
  const rows = sources.flatMap((source) => place(source, source.list.list));
  if (several) waiting.sort((a, b) => a.at - b.at);
  const all = several ? sortRows(rows.sort((a, b) => b.at - a.at), sort, eventSorts) : rows;
  const ends = sources.flatMap((source) => (several && source.list.more ? [all.findLastIndex((row) => row.device === source.device) + 1] : []));
  const list = several ? onePerLimit(all.slice(0, Math.min(all.length, ...ends))) : all;
  const projects = new Map<string, List['projects'][number]>();
  for (const source of sources)
    for (const project of source.list.projects) {
      const { path, name } = source.home(project);
      projects.set(path, { path, name, sessions: (projects.get(path)?.sessions ?? 0) + project.sessions });
    }
  return { waiting, list: list.slice(0, limit), more: sources.some((source) => source.list.more) || list.length > limit, projects: [...projects.values()].sort((a, b) => compareText(a.name, b.name)) };
}
