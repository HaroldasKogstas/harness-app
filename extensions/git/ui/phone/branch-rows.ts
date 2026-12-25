import { useSyncExternalStore } from 'react';
import { sectionKey, type Branch, type Row, type SectionId } from '../sidebar/rows.ts';

const order: readonly SectionId[] = ['pinned', 'branches', 'remotes', 'stashes', 'tags', 'worktrees', 'submodules'];

const key = 'git-phone-closed';
const listeners = new Set<() => void>();
let closed: readonly SectionId[] | null = null;

function read(): readonly SectionId[] {
  try {
    return (window.localStorage.getItem(key) ?? 'tags,worktrees,submodules').split(',').filter((id): id is SectionId => order.some((item) => item === id));
  } catch {
    return [];
  }
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useClosedSections = (): readonly SectionId[] => useSyncExternalStore(subscribe, () => (closed ??= read()));

export function flipSection(id: SectionId): void {
  const now = closed ?? read();
  closed = now.includes(id) ? now.filter((item) => item !== id) : [...now, id];
  try {
    window.localStorage.setItem(key, closed.join(','));
  } catch {}
  for (const listener of [...listeners]) listener();
}

export const openKeys = (open: readonly string[], shut: readonly SectionId[]): string[] => [...open.filter((item) => !item.startsWith('!sec:')), ...shut.map((id) => `!${sectionKey(id)}`)];

export function phoneRows(rows: readonly Row[], head: Branch | undefined): Row[] {
  const groups = new Map<SectionId, Row[]>();
  let group: Row[] = [];
  for (const row of rows) {
    if (row.type === 'section') groups.set(row.id, (group = []));
    group.push(row);
  }
  const [section, ...branches] = groups.get('branches') ?? [];
  if (section !== undefined && branches.length > 0 && head !== undefined) {
    const ref = `refs/heads/${head.name}`;
    const first: Row = { type: 'branch', key: `head:${ref}`, depth: 0, name: head.name, label: head.name, ref, sha: head.sha, time: head.time, branch: head };
    groups.set('branches', [section, first, ...branches.filter((row) => row.key !== ref || (row.type === 'branch' && row.depth > 0))]);
  }
  return order.flatMap((id) => groups.get(id) ?? []);
}
