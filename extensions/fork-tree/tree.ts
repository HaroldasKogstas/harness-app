import { rangeBounds, sortRows, type ListSort } from '@harness/extension-api';
import type { Filters, Row } from './shared.ts';

export type Node = { row: Row; children: Node[] };
export type Family = { root: Node; newest: number; size: number };
export type ProjectGroup = { project: Row['project']; families: Family[] };

const parentOf = (row: Row): string | null => (row.link === null || row.link.missing !== null ? null : row.link.kind === 'fork' ? row.link.source : row.link.parent);

function rootOf(byId: ReadonlyMap<string, Row>, sessionId: string): string | null {
  const seen = new Set<string>();
  let row = byId.get(sessionId);
  while (row !== undefined && !seen.has(row.sessionId)) {
    seen.add(row.sessionId);
    const parent = parentOf(row);
    const next = parent === null ? undefined : byId.get(parent);
    if (next === undefined) return row.sessionId;
    row = next;
  }
  return row?.sessionId ?? null;
}

const familySorts = { name: (family: Family) => family.root.row.name ?? family.root.row.sessionId.slice(0, 8), activity: (family: Family) => family.newest, size: (family: Family) => family.size };

export function forkTree(rows: readonly Row[], filters: Filters, now: number, focus: string | null = null, sort: ListSort | null = null): ProjectGroup[] {
  const byId = new Map(rows.map((row) => [row.sessionId, row]));
  const children = Map.groupBy(
    rows.filter((row) => {
      const parent = parentOf(row);
      return parent !== null && byId.has(parent);
    }),
    (row) => parentOf(row) ?? '',
  );
  const roots = rows.filter((row) => rootOf(byId, row.sessionId) === row.sessionId);
  const focusRoot = focus === null ? null : rootOf(byId, focus);
  const { from, to } = rangeBounds(filters.date, now);
  const families: Family[] = [];
  for (const root of roots) {
    const rowsOf: Row[] = [];
    const walk = (row: Row): Node => {
      rowsOf.push(row);
      const next = [...(children.get(row.sessionId) ?? [])].filter((child) => !rowsOf.includes(child)).sort((a, b) => (b.lastActivity ?? 0) - (a.lastActivity ?? 0));
      return { row, children: next.map(walk) };
    };
    const node = walk(root);
    const newest = Math.max(...rowsOf.map((row) => row.lastActivity ?? 0));
    const path = root.project?.path ?? null;
    const shown =
      root.sessionId === focusRoot ||
      ((filters.all || rowsOf.some((row) => row.link !== null)) &&
        !filters.noProjects &&
        (path === null || !filters.offProjects.includes(path)) &&
        (from === null || newest >= from) &&
        (to === null || newest < to));
    if (shown) families.push({ root: node, newest, size: rowsOf.length });
  }
  families.sort((a, b) => b.newest - a.newest);
  const groups = new Map<string, ProjectGroup>();
  for (const family of sortRows(families, sort, familySorts)) {
    const project = family.root.row.project;
    const key = project?.path ?? '';
    const group = groups.get(key) ?? { project, families: [] };
    group.families.push(family);
    groups.set(key, group);
  }
  return [...groups.values()];
}
