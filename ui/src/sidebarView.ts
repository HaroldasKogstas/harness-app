import { showsRunning, type ListedSession, type SessionState } from '@harness/protocol/sessions';
import type { FilterMode, SessionSort } from '@harness/protocol/settings';
import { compareTextLoose } from '@harness/protocol/list-sort';

export type SessionKeys = {
  activity(session: ListedSession): number | null;
  length(session: ListedSession): number;
  viewed(session: ListedSession): number | null;
};

export const rowName = (session: ListedSession): string => session.name ?? session.sessionId.slice(0, 8);

export const projectName = (session: ListedSession): string => session.project?.name ?? 'No Project';

export const filterText = (text: string): string => text.trim().toLowerCase();

export const nameHas = (name: string, text: string): boolean => text !== '' && name.toLowerCase().includes(text);

export function filterSessions(sessions: readonly ListedSession[], text: string, mode: FilterMode): readonly ListedSession[] {
  const wanted = filterText(text);
  if (wanted === '') return sessions;
  return sessions.filter((session) => (mode !== 'sessions' && nameHas(projectName(session), wanted)) || (mode !== 'projects' && nameHas(rowName(session), wanted)));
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
  const main =
    sort.by === 'name'
      ? (a: ListedSession, b: ListedSession) => sign * byText(rowName(a), rowName(b))
      : sort.by === 'length'
        ? (a: ListedSession, b: ListedSession) => sign * (keys.length(a) - keys.length(b))
        : time(sort.by === 'created' ? (session) => session.created : sort.by === 'viewed' ? keys.viewed : keys.activity);
  return (a, b) => main(a, b) || (a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0);
}

export function sortProjects<G extends { path: string; name: string; newest: number }>(groups: readonly G[], sort: 'name' | 'activity' | 'drag', positions: Readonly<Record<string, number>>): G[] {
  const byName = (a: G, b: G): number => byText(a.name, b.name);
  if (sort === 'activity') return [...groups].sort((a, b) => b.newest - a.newest || byName(a, b));
  if (sort === 'name') return [...groups].sort(byName);
  return [...groups].sort((a, b) => (positions[a.path] ?? Infinity) - (positions[b.path] ?? Infinity) || byName(a, b));
}
