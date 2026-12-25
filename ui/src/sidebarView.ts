import { showsRunning, type ListedSession, type Origin, type ProjectGroup, type ProjectMarks, type ProjectView, type SessionState } from '@harness/protocol/sessions';
import type { FilterMode, SessionSort } from '@harness/protocol/settings';
import { compareTextLoose } from '@harness/protocol/list-sort';

export type SessionKeys = {
  activity(session: ListedSession): number | null;
  length(session: ListedSession): number;
  viewed(session: ListedSession): number | null;
  device?(session: ListedSession): number;
};

export const originNames: Record<Origin, string> = { app: 'App', cli: 'CLI', rider: 'Rider', harness: 'Harness' };

export const rowName = (session: ListedSession): string => session.name ?? session.sessionId.slice(0, 8);

export const projectName = (session: ListedSession): string => session.project?.name ?? 'No Project';

const foldChar = (char: string): string => {
  const plain = char.normalize('NFD').charAt(0).toLowerCase();
  return plain.length === 1 ? plain : char;
};

const foldText = (text: string): string => Array.from({ length: text.length }, (_, index) => foldChar(text.charAt(index))).join('');

export const filterWords = (text: string): string[] => foldText(text).split(/\s+/).filter((word) => word !== '');

export function wordRanges(name: string, words: readonly string[]): Array<[number, number]> {
  const folded = foldText(name);
  const found: Array<[number, number]> = [];
  for (const word of words) for (let at = folded.indexOf(word); at !== -1; at = folded.indexOf(word, at + word.length)) found.push([at, at + word.length]);
  const ranges: Array<[number, number]> = [];
  for (const [from, to] of found.sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    const last = ranges.at(-1);
    if (last !== undefined && from <= last[1]) last[1] = Math.max(last[1], to);
    else ranges.push([from, to]);
  }
  return ranges;
}

export function filterSessions(sessions: readonly ListedSession[], text: string, mode: FilterMode): readonly ListedSession[] {
  const words = filterWords(text);
  if (words.length === 0) return sessions;
  return sessions.filter((session) => {
    const project = mode === 'sessions' ? '' : foldText(projectName(session));
    const name = mode === 'projects' ? '' : foldText(rowName(session));
    return words.every((word) => project.includes(word) || name.includes(word));
  });
}

export const stateKinds = (active: boolean, unread: boolean): string => (active && unread ? 'active or unread' : active ? 'active' : 'unread');

export const isActive = (state: SessionState | undefined): boolean => state?.state === 'needs-you' || showsRunning(state);

export function filterByState(sessions: readonly ListedSession[], states: Readonly<Record<string, SessionState>>, active: boolean, unread: boolean, keep: string | null): readonly ListedSession[] {
  if (!active && !unread) return sessions;
  return sessions.filter((session) => {
    const state = states[session.sessionId];
    return session.sessionId === keep || (active && isActive(state)) || (unread && state?.unread === true);
  });
}

const byText = (a: string, b: string): number => compareTextLoose(a, b);

export function compareSessions(sort: SessionSort, keys: SessionKeys): (a: ListedSession, b: ListedSession) => number {
  const sign = sort.direction === 'asc' ? 1 : -1;
  const time = (key: (session: ListedSession) => number | null) => (a: ListedSession, b: ListedSession) => {
    const left = key(a);
    const right = key(b);
    if (left === null || right === null) return left === right ? 0 : left === null ? 1 : -1;
    return sign * (left - right);
  };
  const device = keys.device ?? (() => 0);
  const newest = (a: ListedSession, b: ListedSession): number => {
    const left = keys.activity(a);
    const right = keys.activity(b);
    return left === null || right === null ? (left === right ? 0 : left === null ? 1 : -1) : right - left;
  };
  const main =
    sort.by === 'name'
      ? (a: ListedSession, b: ListedSession) => sign * byText(rowName(a), rowName(b))
      : sort.by === 'length'
        ? (a: ListedSession, b: ListedSession) => sign * (keys.length(a) - keys.length(b))
        : sort.by === 'device'
          ? (a: ListedSession, b: ListedSession) => sign * (device(a) - device(b)) || newest(a, b)
          : time(sort.by === 'created' ? (session) => session.created : sort.by === 'viewed' ? keys.viewed : keys.activity);
  return (a, b) => main(a, b) || (a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0);
}

export function deviceSections<D extends { id: string; name: string }>(sessions: readonly ListedSession[], deviceOf: (session: ListedSession) => string | null, own: D, others: readonly D[]): Array<{ device: D; sessions: ListedSession[] }> {
  const known = new Map(others.map((device) => [device.id, device]));
  const mine: ListedSession[] = [];
  const byDevice = new Map<string, ListedSession[]>();
  for (const session of sessions) {
    const id = deviceOf(session);
    if (id === null || !known.has(id)) mine.push(session);
    else byDevice.set(id, [...(byDevice.get(id) ?? []), session]);
  }
  const rest = [...known.values()].filter((device) => byDevice.has(device.id)).sort((a, b) => byText(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return [...(mine.length === 0 ? [] : [{ device: own, sessions: mine }]), ...rest.map((device) => ({ device, sessions: byDevice.get(device.id) ?? [] }))];
}

export function twinFolders(projects: ReadonlyArray<{ path: string; name: string }>): Map<string, string> {
  const byName = new Map<string, string[]>();
  for (const { path, name } of projects) byName.set(name.toLowerCase(), [...(byName.get(name.toLowerCase()) ?? []), path]);
  return new Map([...byName.values()].flatMap((paths) => (paths.length < 2 ? [] : paths.map((path): [string, string] => [path, path.split(/[\\/]/).filter(Boolean).at(-2) ?? path]))));
}

export function sortProjects<G extends { path: string; name: string; newest: number }>(groups: readonly G[], sort: 'name' | 'activity' | 'drag', positions: Readonly<Record<string, number>>): G[] {
  const byName = (a: G, b: G): number => byText(a.name, b.name);
  if (sort === 'activity') return [...groups].sort((a, b) => b.newest - a.newest || byName(a, b));
  if (sort === 'name') return [...groups].sort(byName);
  return [...groups].sort((a, b) => (positions[a.path] ?? Infinity) - (positions[b.path] ?? Infinity) || byName(a, b));
}

export type FoldChange = { collapsed: boolean } | { opened: boolean };

export function foldAll(paths: readonly string[], views: Readonly<Record<string, ProjectView>>, marks: Readonly<Record<string, ProjectMarks>>): { open: boolean; changes: Array<[path: string, change: FoldChange]> } {
  const quiet = (path: string): boolean => marks[path]?.unimportant === true;
  const isOpen = (path: string): boolean => (quiet(path) ? views[path]?.opened === true : views[path]?.collapsed !== true);
  const open = paths.some(isOpen);
  const changed = paths.filter((path) => (open ? isOpen(path) : !quiet(path)));
  return { open, changes: changed.map((path) => [path, quiet(path) ? { opened: false } : { collapsed: open }]) };
}

export type ProjectSections<G> = { pinned: G[]; groups: Array<{ group: ProjectGroup; projects: G[] }>; rest: G[] };

export function projectSections<G extends { path: string; name: string; newest: number }>(
  projects: readonly G[],
  sort: 'name' | 'activity' | 'drag',
  views: Readonly<Record<string, ProjectView>>,
  groups: readonly ProjectGroup[],
  marks: Readonly<Record<string, ProjectMarks>>,
): ProjectSections<G> {
  const positions = Object.fromEntries(Object.entries(views).flatMap(([path, view]) => (view.position === undefined ? [] : [[path, view.position]])));
  const known = new Set(groups.map((group) => group.id));
  const groupOf = (project: G): string | null => {
    const group = views[project.path]?.group;
    return group !== undefined && known.has(group) ? group : null;
  };
  const free = projects.filter((project) => groupOf(project) === null);
  const pinned = (project: G): boolean => marks[project.path]?.pinned === true;
  const low = (project: G): number => (marks[project.path]?.unimportant === true ? 1 : 0);
  return {
    pinned: sortProjects(free.filter(pinned), sort, positions),
    groups: groups.map((group) => ({ group, projects: sortProjects(projects.filter((project) => groupOf(project) === group.id), 'drag', positions) })),
    rest: sortProjects(
      free.filter((project) => !pinned(project)),
      sort,
      positions,
    ).sort((a, b) => low(a) - low(b)),
  };
}

export function dropOrder(order: readonly string[], dragged: string, target: string | null): string[] {
  const from = order.indexOf(dragged);
  const to = target === null ? -1 : order.indexOf(target);
  const rest = order.filter((item) => item !== dragged);
  if (to === -1) return [...rest, dragged];
  rest.splice(rest.indexOf(target as string) + (from !== -1 && from < to ? 1 : 0), 0, dragged);
  return rest;
}

export function stepOrder(order: readonly string[], item: string, by: -1 | 1): string[] {
  const at = order.indexOf(item);
  const to = at + by;
  if (at === -1 || to < 0 || to >= order.length) return [...order];
  const next = [...order];
  [next[at], next[to]] = [next[to] as string, item];
  return next;
}
